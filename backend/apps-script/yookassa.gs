/**
 * YooKassa helpers for the existing E-Hookah Google Apps Script.
 *
 * This file intentionally does not define doGet(e) or doPost(e).
 * See README.md before connecting it to the existing web-app handlers.
 *
 * TEST MODE ONLY: live payments are hard-blocked.
 * Fiscal receipts are not configured by this module.
 */

var YK_PAYMENT_HEADERS_ = [
  "ID заказа",
  "Дата создания",
  "ID запроса клиента",
  "Ключ защиты от повторов",
  "ID платежа",
  "Сумма",
  "Валюта",
  "Статус платежа",
  "Ссылка на оплату",
  "Дата оплаты",
  "Тестовый режим",
  "Корзина (JSON)",
  "Токен проверки статуса",
  "Имя клиента",
  "Телефон клиента",
  "Адрес клиента",
  "Комментарий клиента",
  "Последняя ошибка",
  "Состав заказа (JSON)",
  "Статус переноса в «Заявка»"
];

var YK_PAYMENT_LEGACY_HEADERS_ = [
  "Order ID",
  "Created At",
  "Client Request ID",
  "Idempotence Key",
  "Payment ID",
  "Amount",
  "Currency",
  "Payment Status",
  "Confirmation URL",
  "Paid At",
  "Test Mode",
  "Cart JSON",
  "Status Token",
  "Customer Name",
  "Customer Phone",
  "Customer Address",
  "Customer Comment",
  "Last Error",
  "Order Items JSON",
  "Order Sheet Sync Status"
];

function ykRoutePost_(e) {
  var rawBody = e && e.postData && e.postData.contents
    ? String(e.postData.contents)
    : '';

  if (!rawBody || rawBody.length > CONFIG.MAX_REQUEST_BODY_LENGTH) return null;

  var body;
  try {
    body = JSON.parse(rawBody);
  } catch (error) {
    return null;
  }

  if (!body || body.action !== 'create_yookassa_payment') return null;

  try {
    return ykJsonOutput_({
      success: true,
      payment: ykCreatePayment_(body)
    });
  } catch (error) {
    console.error('YooKassa create payment failed:', error);
    return ykJsonOutput_({
      success: false,
      message: error && (error.publicMessage || error.isPublic)
        ? error.message
        : 'Не удалось создать платёж. Попробуйте позже.'
    });
  }
}

function ykRouteGet_(e) {
  var params = e && e.parameter ? e.parameter : {};
  if (params.action !== 'yookassa_payment_status') return null;

  try {
    var result = ykGetPublicPaymentStatus_(params.order_id, params.status_token);
    var callback = String(params.callback || '');

    if (callback) {
      if (!/^[A-Za-z_$][A-Za-z0-9_$]{0,100}$/.test(callback)) {
        throw ykPublicError_('Некорректный callback.');
      }
      return ContentService.createTextOutput(callback + '(' + JSON.stringify(result) + ');')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }

    return ykJsonOutput_(result);
  } catch (error) {
    return ykJsonOutput_({
      success: false,
      message: error && error.publicMessage
        ? error.publicMessage
        : 'Не удалось получить статус платежа.'
    });
  }
}

function ykCreatePayment_(request) {
  var config = ykGetConfig_();

  if (String(request.website || '').trim()) {
    throw ykPublicError_('Не удалось обработать запрос.');
  }

  if (typeof isTurnstileEnabled_ !== 'function' || !isTurnstileEnabled_() ||
      typeof verifyTurnstileToken_ !== 'function') {
    throw ykPublicError_('Проверка безопасности временно недоступна.');
  }

  verifyTurnstileToken_(request.turnstile_token || request.turnstileToken);

  var cart = ykValidateCart_(request.items);
  var customer = ykValidateCustomer_(request);
  var requestId = ykValidateRequestId_(request.request_id);

  if (typeof enforceOrderRateLimit_ !== 'function') {
    throw ykPublicError_('Сервис временно недоступен. Попробуйте позже.');
  }

  enforceOrderRateLimit_(customer.phone);

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var catalog = ykReadCatalog_(config);
    var calculated = ykCalculateAmount_(cart, catalog);
    var sheet = ykGetPaymentsSheet_(config);
    var existing = ykFindPaymentByRequestId_(sheet, requestId);

    if (existing) {
      var sameOrder = existing.amount === calculated.amount &&
        existing.currency === config.currency &&
        existing.cartJson === JSON.stringify(cart) &&
        existing.customerName === customer.name &&
        existing.customerPhone === customer.phone &&
        existing.customerAddress === customer.address &&
        existing.customerComment === customer.comment;

      if (!sameOrder) {
        throw ykPublicError_(
          'Идентификатор запроса уже использован. Обновите страницу и повторите попытку.'
        );
      }

      if (existing.paymentId && existing.confirmationUrl &&
          (existing.status === 'pending' || existing.status === 'waiting_for_capture')) {
        return ykPaymentResponse_(existing, true);
      }

      if (existing.status === 'succeeded') {
        return ykPaymentResponse_(existing, true);
      }

      if (existing.status === 'canceled') {
        throw ykPublicError_(
          'Этот платёж уже отменён. Обновите страницу и создайте новый тестовый платёж.'
        );
      }

      return ykSendPayment_(
        config, sheet, existing.row, existing.orderId, existing.idempotenceKey,
        existing.statusToken, existing.amount, requestId
      );
    }

    var orderId = Utilities.getUuid();
    var idempotenceKey = Utilities.getUuid();
    var statusToken = Utilities.getUuid() + Utilities.getUuid();

    sheet.appendRow([
      orderId,
      new Date(),
      requestId,
      idempotenceKey,
      '',
      calculated.amount,
      config.currency,
      'creating',
      '',
      '',
      true,
      JSON.stringify(cart),
      statusToken,
      safeSheetText_(customer.name),
      safeSheetText_(customer.phone),
      safeSheetText_(customer.address),
      safeSheetText_(customer.comment),
      '',
      JSON.stringify(calculated.items),
      ''
    ]);

    return ykSendPayment_(
      config, sheet, sheet.getLastRow(), orderId, idempotenceKey,
      statusToken, calculated.amount, requestId
    );
  } finally {
    lock.releaseLock();
  }
}

function ykSendPayment_(config, sheet, rowNumber, orderId,
                        idempotenceKey, statusToken, amount, requestId) {
  var paymentRequest = {
    amount: { value: amount, currency: config.currency },
    capture: true,
    confirmation: {
      type: 'redirect',
      return_url: ykBuildReturnUrl_(config.returnUrl, orderId, statusToken)
    },
    description: 'Заказ ' + orderId,
    metadata: { order_id: orderId, request_id: requestId }
  };

  try {
    var response = ykApiRequest_(
      'post', '/payments', paymentRequest, idempotenceKey, config
    );

    var responseAmountMatches = response.amount &&
      Number(response.amount.value).toFixed(2) === Number(amount).toFixed(2) &&
      response.amount.currency === config.currency;
    var responseMetadataMatches = response.metadata &&
      String(response.metadata.order_id || '') === orderId &&
      String(response.metadata.request_id || '') === requestId;

    if (!response.id || !response.confirmation ||
        !response.confirmation.confirmation_url ||
        response.test !== true ||
        !responseAmountMatches ||
        !responseMetadataMatches) {
      throw new Error('Unexpected, mismatched or non-test YooKassa payment response.');
    }

    var row = sheet.getRange(rowNumber, 1, 1, YK_PAYMENT_HEADERS_.length).getValues()[0];
    row[4] = response.id;
    row[7] = response.status || 'pending';
    row[8] = response.confirmation.confirmation_url;
    row[9] = response.paid ? (response.captured_at || new Date()) : '';
    row[17] = '';
    sheet.getRange(rowNumber, 1, 1, YK_PAYMENT_HEADERS_.length).setValues([row]);

    if (response.status === 'succeeded' && response.paid === true) {
      var paidAt = response.captured_at || new Date();
      sheet.getRange(rowNumber, 10).setValue(paidAt);

      try {
        ykSyncSuccessfulPaymentToOrders_(config, sheet, rowNumber, paidAt);
      } catch (syncError) {
        console.error('Unable to mirror immediately paid YooKassa order:', syncError);
      }
    }

    return {
      order_id: orderId,
      payment_id: response.id,
      status: response.status || 'pending',
      confirmation_url: response.confirmation.confirmation_url,
      status_token: statusToken,
      reused: false
    };
  } catch (error) {
    sheet.getRange(rowNumber, 8).setValue('creation_failed');
    sheet.getRange(rowNumber, 18).setValue(String(error.message || error).slice(0, 500));
    throw ykPublicError_('Платёжный сервис временно недоступен. Попробуйте позже.');
  }
}

function ykPaymentResponse_(record, reused) {
  return {
    order_id: record.orderId,
    payment_id: record.paymentId,
    status: record.status,
    confirmation_url: record.confirmationUrl,
    status_token: record.statusToken,
    reused: Boolean(reused)
  };
}

function ykBuildReturnUrl_(baseUrl, orderId, statusToken) {
  var separator = baseUrl.indexOf('?') === -1 ? '?' : '&';
  return baseUrl + separator +
    'order_id=' + encodeURIComponent(orderId) +
    '&payment_status_token=' + encodeURIComponent(statusToken);
}

/**
 * Apps Script ContentService serves responses through a Google redirect URL.
 * To avoid relying on redirect handling for YooKassa notifications, pending
 * payment states are reconciled by querying YooKassa from a time-driven trigger.
 */
function ykReconcilePendingPayments_() {
  var config = ykGetConfig_();
  var sheet = ykGetPaymentsSheet_(config);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return;

  var checked = 0;
  for (var i = values.length - 1; i >= 1 && checked < 20; i -= 1) {
    var paymentId = String(values[i][4] || '');
    var status = String(values[i][7] || '');
    var syncStatus = String(values[i][19] || '');
    var needsOrderSync = status === 'succeeded' && syncStatus !== 'saved';
    var needsStatusRefresh = status === 'pending' || status === 'waiting_for_capture';

    if (!paymentId || (!needsOrderSync && !needsStatusRefresh)) {
      continue;
    }

    checked += 1;
    try {
      if (needsOrderSync) {
        ykSyncSuccessfulPaymentToOrders_(
          config, sheet, i + 1, values[i][9] || new Date()
        );
      } else {
        ykRefreshPaymentStatus_(config, sheet, i + 1, String(values[i][0]));
      }
    } catch (error) {
      console.error('YooKassa status/sync check failed for ' + paymentId + ':', error);
      sheet.getRange(i + 1, 18)
        .setValue(safeSheetText_(String(error.message || error).slice(0, 500)));
    }
  }
}

function ykInstallPaymentReconciliationTrigger_() {
  var handler = 'ykReconcilePendingPayments_';
  var exists = ScriptApp.getProjectTriggers().some(function(trigger) {
    return trigger.getHandlerFunction() === handler;
  });

  if (!exists) {
    ScriptApp.newTrigger(handler).timeBased().everyMinutes(5).create();
  }
}

function ykRemovePaymentReconciliationTrigger_() {
  ScriptApp.getProjectTriggers().forEach(function(trigger) {
    if (trigger.getHandlerFunction() === 'ykReconcilePendingPayments_') {
      ScriptApp.deleteTrigger(trigger);
    }
  });
}

function ykGetPublicPaymentStatus_(orderId, statusToken) {
  var validOrderId = String(orderId || '').trim();
  var validToken = String(statusToken || '').trim();
  if (!validOrderId || !validToken) throw ykPublicError_('Платёж не найден.');

  var config = ykGetConfig_();
  var sheet = ykGetPaymentsSheet_(config);
  var values = sheet.getDataRange().getValues();

  for (var i = 1; i < values.length; i += 1) {
    if (String(values[i][0]) !== validOrderId ||
        String(values[i][12]) !== validToken) {
      continue;
    }

    var status = String(values[i][7] || 'pending');
    if (values[i][4] && status !== 'succeeded' && status !== 'canceled') {
      try {
        status = ykRefreshPaymentStatus_(config, sheet, i + 1, validOrderId);
      } catch (error) {
        console.error('YooKassa public status refresh failed:', error);
      }
    } else if (values[i][4] && status === 'succeeded' &&
               String(values[i][19] || '') !== 'saved') {
      try {
        ykSyncSuccessfulPaymentToOrders_(
          config, sheet, i + 1, values[i][9] || new Date()
        );
      } catch (error) {
        console.error('YooKassa successful order sync failed:', error);
      }
    }

    var current = sheet.getRange(i + 1, 1, 1, YK_PAYMENT_HEADERS_.length).getValues()[0];

    return {
      success: true,
      payment: {
        order_id: validOrderId,
        status: status,
        amount: String(current[5]),
        currency: String(current[6])
      }
    };
  }

  throw ykPublicError_('Платёж не найден.');
}


/**
 * Refreshes a payment from YooKassa before treating it as paid.
 * Only authenticated API data can move the local record to a final state.
 */
function ykRefreshPaymentStatus_(config, sheet, rowNumber, expectedOrderId) {
  var row = sheet.getRange(rowNumber, 1, 1, YK_PAYMENT_HEADERS_.length).getValues()[0];
  var paymentId = String(row[4] || '');
  var currentStatus = String(row[7] || 'pending');

  if (!paymentId || currentStatus === 'canceled') {
    return currentStatus;
  }

  if (currentStatus === 'succeeded') {
    ykSyncSuccessfulPaymentToOrders_(
      config, sheet, rowNumber, row[9] || new Date()
    );
    return currentStatus;
  }

  var payment = ykApiRequest_(
    'get', '/payments/' + encodeURIComponent(paymentId), null, null, config
  );

  var amountMatches = payment.amount &&
    Number(payment.amount.value).toFixed(2) === Number(row[5]).toFixed(2) &&
    payment.amount.currency === String(row[6]);

  if (!payment.metadata ||
      String(payment.metadata.order_id || '') !== expectedOrderId ||
      !amountMatches ||
      payment.test !== true) {
    throw new Error('YooKassa payment verification failed.');
  }

  var nextStatus = currentStatus;
  if (payment.status === 'succeeded' && payment.paid === true) {
    nextStatus = 'succeeded';
    var paidAt = payment.captured_at || new Date();

    ykSyncSuccessfulPaymentToOrders_(config, sheet, rowNumber, paidAt);
    sheet.getRange(rowNumber, 10).setValue(paidAt);
  } else if (payment.status === 'canceled') {
    nextStatus = 'canceled';
    sheet.getRange(rowNumber, 10).clearContent();
  } else if (payment.status === 'waiting_for_capture') {
    nextStatus = 'waiting_for_capture';
  } else if (payment.status === 'pending') {
    nextStatus = 'pending';
  }

  if (nextStatus !== currentStatus) {
    sheet.getRange(rowNumber, 8).setValue(nextStatus);
  }

  sheet.getRange(rowNumber, 18).clearContent();
  return nextStatus;
}


/**
 * Copies a verified successful YooKassa payment into the regular Orders sheet.
 * The script lock prevents duplicate rows when the status endpoint and trigger
 * reconcile the same payment concurrently.
 */
function ykSyncSuccessfulPaymentToOrders_(config, paymentSheet, paymentRowNumber, paidAt) {
  var lock = LockService.getScriptLock();
  var acquiredLock = false;

  if (!lock.hasLock()) {
    lock.waitLock(15000);
    acquiredLock = true;
  }

  try {
    var row = paymentSheet.getRange(
      paymentRowNumber, 1, 1, YK_PAYMENT_HEADERS_.length
    ).getValues()[0];

    if (String(row[19] || '') === 'saved') return;

    var orderItems = ykGetPaymentOrderItems_(row, config);
    ykSavePaymentOrderToOrders_(config, row, orderItems, paidAt || row[9] || new Date());

    paymentSheet.getRange(paymentRowNumber, 20).setValue('saved');
    paymentSheet.getRange(paymentRowNumber, 18).clearContent();
  } catch (error) {
    try {
      paymentSheet.getRange(paymentRowNumber, 20)
        .setValue('error: ' + String(error.message || error).slice(0, 400));
    } catch (writeError) {
      console.error('Unable to record YooKassa order sync error:', writeError);
    }
    throw error;
  } finally {
    if (acquiredLock) lock.releaseLock();
  }
}


/**
 * Uses the item snapshot captured when payment was created. For older payment
 * rows, rebuilds the snapshot only if current catalog prices still match the
 * amount actually charged; otherwise it refuses to write inaccurate details.
 */
function ykGetPaymentOrderItems_(paymentRow, config) {
  var rawSnapshot = String(paymentRow[18] || '').trim();
  var items;

  if (rawSnapshot) {
    items = JSON.parse(rawSnapshot);
  } else {
    var cart = JSON.parse(String(paymentRow[11] || '[]'));
    var catalog = ykReadCatalog_(config);
    var calculated = ykCalculateAmount_(cart, catalog);

    if (Number(calculated.amount).toFixed(2) !== Number(paymentRow[5]).toFixed(2)) {
      throw new Error(
        'Нельзя безопасно восстановить состав старого заказа: цены каталога изменились.'
      );
    }

    items = calculated.items;
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('В платёжной записи отсутствует состав заказа.');
  }

  var normalized = items.map(function(item) {
    var quantity = Number(item && item.quantity);
    var unitPrice = Number(item && item.unit_price);
    var total = Number(item && item.total);
    var name = String(item && item.name || '').trim();
    var id = String(item && item.id || '').trim();

    if (!id || !name || !Number.isInteger(quantity) || quantity < 1 ||
        !Number.isFinite(unitPrice) || unitPrice < 0 ||
        !Number.isFinite(total) || total < 0 ||
        Math.round(unitPrice * 100) * quantity !== Math.round(total * 100)) {
      throw new Error('Снимок состава заказа повреждён.');
    }

    return {
      id: id,
      name: name,
      quantity: quantity,
      unit_price: unitPrice,
      total: total
    };
  });

  var totalCents = normalized.reduce(function(sum, item) {
    return sum + Math.round(item.total * 100);
  }, 0);
  var expectedCents = Math.round(Number(paymentRow[5]) * 100);

  if (totalCents !== expectedCents) {
    throw new Error('Сумма состава заказа не совпадает с подтверждённой суммой платежа.');
  }

  return normalized;
}


/**
 * Creates or updates exactly one row in the regular Orders sheet.
 * Existing columns and the hidden request-id column are preserved.
 */
function ykSavePaymentOrderToOrders_(config, paymentRow, items, paidAt) {
  if (typeof CONFIG === 'undefined' || !CONFIG.ORDER_HEADERS ||
      typeof safeSheetText_ !== 'function' || typeof formatRubles_ !== 'function') {
    throw new Error('Не загружены функции основного модуля заказов.');
  }

  if (typeof getOrdersSheet_ !== 'function') {
    throw new Error('Не найдена функция доступа к листу "Заявка".');
  }

  var spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  var sheet = getOrdersSheet_(spreadsheet);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(CONFIG.ORDERS_SHEET_NAME);
    sheet.getRange(1, 1, 1, CONFIG.ORDER_HEADERS.length)
      .setValues([CONFIG.ORDER_HEADERS]);
    sheet.setFrozenRows(1);
  }

  var baseHeaders = sheet.getRange(1, 1, 1, CONFIG.ORDER_HEADERS.length)
    .getDisplayValues()[0]
    .map(function(value) { return String(value).trim(); });

  var validBaseHeaders = CONFIG.ORDER_HEADERS.every(function(header, index) {
    return baseHeaders[index] === header;
  });

  if (!validBaseHeaders) {
    throw new Error('Структура листа "Заказы" не соответствует ожидаемой.');
  }

  var headerWidth = Math.max(sheet.getLastColumn(), CONFIG.ORDER_HEADERS.length);
  var headers = sheet.getRange(1, 1, 1, headerWidth)
    .getDisplayValues()[0]
    .map(function(value) { return String(value).trim(); });

  function ensureHeaderColumn(header) {
    var existingIndex = headers.indexOf(header);
    if (existingIndex !== -1) return existingIndex + 1;

    var column = Math.max(sheet.getLastColumn(), headers.length) + 1;
    sheet.getRange(1, column).setValue(header);
    headers[column - 1] = header;
    return column;
  }

  var requestIdColumn = ensureHeaderColumn(CONFIG.ORDER_REQUEST_ID_HEADER);
  var paymentColumns = {
    paidAt: ensureHeaderColumn('Дата оплаты')
  };

  ensureHeaderColumn('Способ оплаты');
  ensureHeaderColumn('Статус оплаты');
  ensureHeaderColumn('ID платежа');
  ensureHeaderColumn('Валюта');
  ensureHeaderColumn('Режим оплаты');

  try {
    sheet.hideColumns(requestIdColumn);
  } catch (error) {
    console.warn('Не удалось скрыть служебную колонку ID запроса.');
  }

  var orderId = String(paymentRow[0] || '').trim();
  var requestId = String(paymentRow[2] || '').trim();
  var paymentId = String(paymentRow[4] || '').trim();
  var amount = Number(paymentRow[5]);
  var currency = String(paymentRow[6] || '').trim();
  var isTestPayment = paymentRow[10] === true || String(paymentRow[10]).toLowerCase() === 'true';

  if (!orderId || !requestId || !paymentId || !Number.isFinite(amount) || amount <= 0) {
    throw new Error('В платёжной записи не хватает обязательных данных заказа.');
  }

  var itemsText = items.map(function(item) {
    return item.name + ' [ID: ' + item.id + '] × ' + item.quantity +
      ' (' + formatRubles_(item.unit_price) + ' / шт.) = ' + formatRubles_(item.total);
  }).join('\n');
  var quantities = items.map(function(item) { return item.quantity; }).join(', ');
  var createdAt = paymentRow[1] instanceof Date ? paymentRow[1] : new Date(paymentRow[1]);
  var paymentDate = paidAt instanceof Date ? paidAt : new Date(paidAt);
  var outputRow = new Array(headers.length).fill('');
  var lastRow = sheet.getLastRow();
  var targetRow = 0;
  var orderIdColumn = headers.indexOf('ID заказа') + 1;

  if (lastRow >= 2) {
    var orderMatch = sheet.getRange(2, orderIdColumn, lastRow - 1, 1)
      .createTextFinder(orderId)
      .matchCase(true)
      .matchEntireCell(true)
      .findNext();

    if (orderMatch) targetRow = orderMatch.getRow();

    if (!targetRow) {
      var requestMatch = sheet.getRange(2, requestIdColumn, lastRow - 1, 1)
        .createTextFinder(requestId)
        .matchCase(true)
        .matchEntireCell(true)
        .findNext();

      if (requestMatch) {
        var existingId = String(
          sheet.getRange(requestMatch.getRow(), orderIdColumn).getDisplayValue() || ''
        ).trim();

        if (existingId && existingId !== orderId) {
          throw new Error('ID запроса уже связан с другим заказом в листе "Заказы".');
        }

        targetRow = requestMatch.getRow();
      }
    }
  }

  if (targetRow) {
    outputRow = sheet.getRange(targetRow, 1, 1, headers.length).getValues()[0];
  } else {
    targetRow = lastRow + 1;
  }

  var valuesByHeader = {
    'Дата': createdAt,
    'ID заказа': orderId,
    'Товары': safeSheetText_(itemsText),
    'Количество': safeSheetText_(quantities),
    'Сумма, RUB': amount,
    'Имя': safeSheetText_(paymentRow[13]),
    'Телефон': safeSheetText_(paymentRow[14]),
    'Адрес': safeSheetText_(paymentRow[15]),
    'Комментарий': safeSheetText_(paymentRow[16]),
    'Статус заказа': isTestPayment ? 'Тестовая оплата успешна' : 'Оплачен',
    'Способ оплаты': 'Онлайн',
    'Статус оплаты': isTestPayment ? 'Успешно (тест)' : 'Успешно',
    'ID платежа': paymentId,
    'Дата оплаты': paymentDate,
    'Валюта': currency,
    'Режим оплаты': isTestPayment ? 'Тестовый' : 'Боевой'
  };

  Object.keys(valuesByHeader).forEach(function(header) {
    var column = headers.indexOf(header);
    if (column === -1) throw new Error('Не удалось создать колонку "' + header + '".');
    outputRow[column] = valuesByHeader[header];
  });

  outputRow[requestIdColumn - 1] = requestId;
  sheet.getRange(targetRow, 1, 1, headers.length).setValues([outputRow]);
  sheet.getRange(targetRow, 5).setNumberFormat('#,##0.00 "₽"');
  sheet.getRange(targetRow, paymentColumns.paidAt).setNumberFormat('dd.MM.yyyy HH:mm:ss');
  SpreadsheetApp.flush();
}


function ykGetConfig_() {
  var properties = PropertiesService.getScriptProperties();
  var configuredPaymentsSheetName = String(
    properties.getProperty('YK_PAYMENTS_SHEET_NAME') || ''
  ).trim();
  var config = {
    enabled: properties.getProperty('YK_PAYMENTS_ENABLED') === 'true',
    mode: properties.getProperty('YK_MODE') || '',
    shopId: properties.getProperty('YK_TEST_SHOP_ID') || '',
    secretKey: properties.getProperty('YK_TEST_SECRET_KEY') || '',
    currency: properties.getProperty('YK_CURRENCY') || '',
    returnUrl: properties.getProperty('YK_RETURN_URL') || '',
    spreadsheetId: properties.getProperty('YK_CATALOG_SPREADSHEET_ID') ||
      properties.getProperty('SPREADSHEET_ID') || '',
    catalogSheetName: properties.getProperty('YK_CATALOG_SHEET_NAME') || 'Каталог',
    paymentsSheetName:
      !configuredPaymentsSheetName || configuredPaymentsSheetName === 'YK_Payments'
        ? 'Оплачен онлайн'
        : configuredPaymentsSheetName
  };

  if (!config.enabled) throw ykPublicError_('Тестовая оплата пока отключена.');
  if (config.mode !== 'test') {
    throw ykPublicError_('В этом модуле разрешён только тестовый режим ЮKassa.');
  }

  if (!/^\d+$/.test(config.shopId)) {
    throw ykPublicError_('Не настроен ID тестового магазина ЮKassa.');
  }

  // Test shop keys use the "test_" prefix. Reject all other key types
  // before making any payment API request to prevent accidental live charges.
  if (!/^test_[A-Za-z0-9_-]+$/.test(config.secretKey)) {
    throw ykPublicError_('Нужен секретный ключ именно тестового магазина ЮKassa.');
  }

  if (config.currency !== 'RUB') {
    throw ykPublicError_('Для тестового каталога должна быть установлена валюта RUB.');
  }

  if (config.returnUrl !== 'https://megarostblr1.github.io/hookahRus/?yk_test=1') {
    throw ykPublicError_('Не настроен адрес возврата тестовой оплаты.');
  }

  if (!config.spreadsheetId) {
    throw ykPublicError_('Не настроена рабочая Google Таблица.');
  }

  return config;
}

function ykReadCatalog_(config) {
  var spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  var sheet = spreadsheet.getSheetByName(config.catalogSheetName);
  if (!sheet) throw ykPublicError_('Не найден лист каталога товаров.');

  var values = sheet.getDataRange().getValues();
  if (values.length < 2) throw ykPublicError_('Каталог товаров пуст.');

  var headers = values[0].map(function(value) { return String(value).trim(); });
  var indexes = {
    id: headers.indexOf('ID'),
    name: headers.indexOf('Название'),
    price: headers.indexOf('Цена, ' + config.currency),
    status: headers.indexOf('Статус'),
    visible: headers.indexOf('Показывать на сайте')
  };

  if (indexes.id < 0 || indexes.name < 0 || indexes.price < 0 ||
      indexes.status < 0 || indexes.visible < 0) {
    throw ykPublicError_(
      'В каталоге должны быть столбцы «ID», «Название», «Цена, ' +
      config.currency + '», «Статус» и «Показывать на сайте».'
    );
  }

  var products = {};
  values.slice(1).forEach(function(row, index) {
    var visible = String(row[indexes.visible] === null ? '' : row[indexes.visible])
      .trim()
      .toLowerCase();

    if (['нет', 'false', '0', 'no'].indexOf(visible) !== -1) return;

    var id = String(row[indexes.id] || '').trim();
    var name = String(row[indexes.name] || '').trim();
    var status = String(row[indexes.status] || '').trim();
    var rawPrice = row[indexes.price];
    var price = typeof rawPrice === 'number'
      ? rawPrice
      : Number(String(rawPrice).trim().replace(',', '.'));

    if (!id && !name) return;

    if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(id) || !name ||
        !Number.isFinite(price) || price <= 0 || !status) {
      console.warn('YooKassa catalog row skipped:', index + 2);
      return;
    }

    if (Object.prototype.hasOwnProperty.call(products, id)) {
      throw ykPublicError_('В каталоге повторяется ID товара. Проверьте таблицу.');
    }

    products[id] = { name: name, price: price, status: status };
  });

  return products;
}

function ykGetProductId_(name) {
  var normalized = String(name).trim().toLowerCase();
  var known = {
    'e-hookah air one': 'air-one',
    'e-hookah air one pro': 'air-one-pro'
  };
  return known[normalized] || 'product';
}

function ykValidateCustomer_(request) {
  var name = String(request.name || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  var phone = String(request.phone || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  var address = String(request.address || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  var comment = String(request.comment || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();

  if (name.length < 2 || name.length > 80 ||
      !/^[\p{L}\p{M}][\p{L}\p{M}'’ -]*$/u.test(name)) {
    throw ykPublicError_('Укажите корректное ФИО.');
  }
  if (!/^[+]?\d[\d\s().-]{6,28}\d$/.test(phone)) {
    throw ykPublicError_('Укажите корректный номер телефона.');
  }
  if (address.length < 5 || address.length > 200) {
    throw ykPublicError_('Укажите корректный адрес.');
  }
  if (comment.length > 500) {
    throw ykPublicError_('Комментарий слишком длинный.');
  }

  return { name: name, phone: phone, address: address, comment: comment };
}

function ykValidateCart_(items) {
  if (!Array.isArray(items) || items.length === 0 || items.length > 50) {
    throw ykPublicError_('Корзина пуста или содержит слишком много позиций.');
  }

  var seen = {};
  var totalQuantity = 0;

  return items.map(function(item) {
    var id = item && String(item.id || '').trim();
    var quantity = Number(item && item.quantity);

    if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(id) ||
        Object.prototype.hasOwnProperty.call(seen, id) ||
        !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw ykPublicError_('Проверьте состав заказа и количество товаров.');
    }

    seen[id] = true;
    totalQuantity += quantity;
    if (totalQuantity > 99) {
      throw ykPublicError_('Слишком большое количество товаров в заказе.');
    }

    return { id: id, quantity: quantity };
  });
}

function ykCalculateAmount_(cart, catalog) {
  var totalCents = 0;
  var items = [];

  cart.forEach(function(item) {
    var product = catalog[item.id];
    if (!product || product.status !== 'В наличии') {
      throw ykPublicError_('Один из товаров недоступен. Обновите каталог.');
    }

    var unitPriceCents = Math.round(product.price * 100);
    var lineTotalCents = unitPriceCents * item.quantity;
    totalCents += lineTotalCents;

    items.push({
      id: item.id,
      name: product.name,
      quantity: item.quantity,
      unit_price: (unitPriceCents / 100).toFixed(2),
      total: (lineTotalCents / 100).toFixed(2)
    });
  });

  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw ykPublicError_('Не удалось рассчитать сумму заказа.');
  }

  return {
    amount: (totalCents / 100).toFixed(2),
    items: items
  };
}

function ykGetPaymentsSheet_(config) {
  var spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  var sheet = spreadsheet.getSheetByName(config.paymentsSheetName);
  var legacySheet = spreadsheet.getSheetByName('YK_Payments');

  if (sheet && legacySheet && legacySheet.getLastRow() > 1) {
    throw new Error(
      'Одновременно существуют листы «Оплачен онлайн» и «YK_Payments» с данными. ' +
      'Объедините их вручную, чтобы не потерять историю платежей.'
    );
  }

  if (!sheet && legacySheet) {
    legacySheet.setName(config.paymentsSheetName);
    sheet = legacySheet;
  }

  if (!sheet) {
    sheet = spreadsheet.insertSheet(config.paymentsSheetName);
    sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length)
      .setValues([YK_PAYMENT_HEADERS_]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length)
      .setValues([YK_PAYMENT_HEADERS_]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  // Accept both the old English and the new Russian column headings.
  // Existing data rows remain untouched.
  var headers = sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length)
    .getDisplayValues()[0]
    .map(function(value) { return String(value).trim(); });

  var valid = headers.every(function(header, index) {
    if (!header && index >= 18) return true;

    return header === YK_PAYMENT_HEADERS_[index] ||
      header === YK_PAYMENT_LEGACY_HEADERS_[index];
  });

  if (!valid) {
    throw new Error(
      'Структура листа "' + config.paymentsSheetName +
      '" не соответствует ожидаемой. Заголовки не изменены.'
    );
  }

  sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length)
    .setValues([YK_PAYMENT_HEADERS_]);
  sheet.setFrozenRows(1);

  return sheet;
}

function ykFindPaymentByRequestId_(sheet, requestId) {
  var values = sheet.getDataRange().getValues();

  for (var i = 1; i < values.length; i += 1) {
    if (String(values[i][2]) !== requestId) continue;

    return {
      row: i + 1,
      orderId: String(values[i][0]),
      idempotenceKey: String(values[i][3]),
      paymentId: String(values[i][4]),
      amount: String(values[i][5]),
      currency: String(values[i][6]),
      status: String(values[i][7]),
      confirmationUrl: String(values[i][8]),
      cartJson: String(values[i][11]),
      statusToken: String(values[i][12]),
      customerName: String(values[i][13]),
      customerPhone: String(values[i][14]),
      customerAddress: String(values[i][15]),
      customerComment: String(values[i][16]),
      orderItemsJson: String(values[i][18] || ''),
      orderSyncStatus: String(values[i][19] || '')
    };
  }

  return null;
}

function ykApiRequest_(method, path, payload, idempotenceKey, config) {
  var headers = {
    Authorization: 'Basic ' +
      Utilities.base64Encode(config.shopId + ':' + config.secretKey),
    Accept: 'application/json'
  };

  if (idempotenceKey) headers['Idempotence-Key'] = idempotenceKey;
  if (payload) headers['Content-Type'] = 'application/json';

  var options = {
    method: method,
    headers: headers,
    muteHttpExceptions: true
  };
  if (payload) options.payload = JSON.stringify(payload);

  var response = UrlFetchApp.fetch(
    'https://api.yookassa.ru/v3' + path,
    options
  );

  var statusCode = response.getResponseCode();
  var text = response.getContentText();
  var result;

  try {
    result = text ? JSON.parse(text) : {};
  } catch (error) {
    throw new Error('ЮKassa вернула некорректный JSON.');
  }

  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(
      'YooKassa API error: ' +
      (result.description || result.message || ('HTTP ' + statusCode))
    );
  }

  return result;
}

function ykValidateRequestId_(value) {
  var id = String(value || '').trim();
  if (!/^[a-zA-Z0-9_-]{8,80}$/.test(id)) {
    throw ykPublicError_(
      'Не удалось идентифицировать запрос. Обновите страницу и повторите попытку.'
    );
  }
  return id;
}

function ykJsonOutput_(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

function ykPublicError_(message) {
  var error = new Error(message);
  error.publicMessage = message;
  return error;
}
