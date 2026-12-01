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
  'Order ID', 'Created At', 'Client Request ID', 'Idempotence Key',
  'Payment ID', 'Amount', 'Currency', 'Payment Status', 'Confirmation URL',
  'Paid At', 'Test Mode', 'Cart JSON', 'Status Token', 'Customer Name',
  'Customer Phone', 'Customer Address', 'Customer Comment', 'Last Error'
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
    if (!paymentId || (status !== 'pending' && status !== 'waiting_for_capture')) {
      continue;
    }

    checked += 1;
    try {
      ykRefreshPaymentStatus_(config, sheet, i + 1, String(values[i][0]));
    } catch (error) {
      console.error('YooKassa status check failed for ' + paymentId + ':', error);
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

  if (!paymentId || currentStatus === 'succeeded' || currentStatus === 'canceled') {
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
    sheet.getRange(rowNumber, 10).setValue(payment.captured_at || new Date());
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

function ykGetConfig_() {
  var properties = PropertiesService.getScriptProperties();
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
    paymentsSheetName: properties.getProperty('YK_PAYMENTS_SHEET_NAME') || 'YK_Payments'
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

  cart.forEach(function(item) {
    var product = catalog[item.id];
    if (!product || product.status !== 'В наличии') {
      throw ykPublicError_('Один из товаров недоступен. Обновите каталог.');
    }

    totalCents += Math.round(product.price * 100) * item.quantity;
  });

  if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
    throw ykPublicError_('Не удалось рассчитать сумму заказа.');
  }

  return { amount: (totalCents / 100).toFixed(2) };
}

function ykGetPaymentsSheet_(config) {
  var spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  var sheet = spreadsheet.getSheetByName(config.paymentsSheetName);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(config.paymentsSheetName);
    sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length)
      .setValues([YK_PAYMENT_HEADERS_]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  if (sheet.getLastRow() > 0) {
    var headers = sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length)
      .getDisplayValues()[0]
      .map(function(value) { return String(value).trim(); });

    var valid = YK_PAYMENT_HEADERS_.every(function(header, index) {
      return headers[index] === header;
    });

    if (!valid) {
      throw new Error('Структура листа "' + config.paymentsSheetName + '" не соответствует ожидаемой.');
    }
  }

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
      customerComment: String(values[i][16])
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
