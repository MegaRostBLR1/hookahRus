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
  "Дата создания","ID заказа","Состав заказа","Сумма","Валюта","Статус платежа",
  "Имя клиента","Телефон клиента","Адрес клиента","Комментарий клиента","Email клиента",
  "ID запроса клиента","Ключ защиты от повторов","ID платежа","Ссылка на оплату",
  "Токен проверки статуса","Статус ЮKassa (служебный)","Статус письма об оплате",
  "Статус уведомления Telegram","Статус уведомления Email"
];
var YK_PAYMENT_COLUMN_ = {
  createdAt:0,orderId:1,orderComposition:2,amount:3,currency:4,status:5,
  customerName:6,customerPhone:7,customerAddress:8,customerComment:9,
  customerEmail:10,requestId:11,idempotenceKey:12,paymentId:13,confirmationUrl:14,
  statusToken:15,providerStatus:16,receiptEmailStatus:17,sellerTelegramStatus:18,
  sellerEmailStatus:19
};

var YK_PAYMENT_META_SHEET_NAME_ = "YK_PaymentMeta";
var YK_PAYMENT_META_HEADERS_ = [
  "ID заказа","Дата оплаты","Тестовый режим",
  "Состав корзины (ID × количество)","Последняя ошибка",
  "Статус переноса в «Заявка»","Учёт склада"
];
var YK_PAYMENT_META_COLUMN_ = {
  orderId:0,paidAt:1,testMode:2,cartItems:3,lastError:4,orderSyncStatus:5,
  stockManaged:6
};


var YK_RETURN_SHEET_NAME_ = 'Возвраты онлайн';
var YK_RETURN_HEADERS_ = [
  'ID возврата', 'ID заказа', 'ID платежа', 'ID возврата YooKassa',
  'Сумма возврата', 'Валюта', 'Состав возврата', 'Причина',
  'Статус возврата', 'Физический возврат', 'Статус склада',
  'Ключ идемпотентности', 'Дата создания', 'Дата обновления', 'Последняя ошибка'
];
var YK_RETURN_COLUMN_ = {
  returnId: 0, orderId: 1, paymentId: 2, refundId: 3, amount: 4, currency: 5,
  composition: 6, reason: 7, refundStatus: 8, physicalReturn: 9, stockStatus: 10,
  idempotenceKey: 11, createdAt: 12, updatedAt: 13, lastError: 14
};

var YK_PAYMENT_PREVIOUS_HEADERS_ = [
  "ID заказа", "Дата создания", "ID запроса клиента", "Ключ защиты от повторов",
  "ID платежа", "Сумма", "Валюта", "Статус платежа", "Ссылка на оплату",
  "Дата оплаты", "Тестовый режим", "Корзина (JSON)", "Токен проверки статуса",
  "Имя клиента", "Телефон клиента", "Адрес клиента", "Комментарий клиента",
  "Последняя ошибка", "Состав заказа (JSON)", "Статус переноса в «Заявка»"
];

var YK_PAYMENT_ENGLISH_TO_PREVIOUS_ = {
  "Order ID": "ID заказа", "Created At": "Дата создания",
  "Client Request ID": "ID запроса клиента", "Idempotence Key": "Ключ защиты от повторов",
  "Payment ID": "ID платежа", "Amount": "Сумма", "Currency": "Валюта",
  "Payment Status": "Статус платежа", "Confirmation URL": "Ссылка на оплату",
  "Paid At": "Дата оплаты", "Test Mode": "Тестовый режим",
  "Cart JSON": "Корзина (JSON)", "Status Token": "Токен проверки статуса",
  "Customer Name": "Имя клиента", "Customer Phone": "Телефон клиента",
  "Customer Address": "Адрес клиента", "Customer Comment": "Комментарий клиента",
  "Customer Email": "Email клиента", "Manual Status": "Ручной статус",
  "YooKassa Status": "Статус ЮKassa (служебный)",
  "Payment Email Status": "Статус письма об оплате",
  "Last Error": "Последняя ошибка", "Order Items JSON": "Состав заказа (JSON)",
  "Order Sheet Sync Status": "Статус переноса в «Заявка»"
};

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

  if (!body) return null;

  if (body.action === 'yookassa_webhook') {
    try {
      return ykJsonOutput_({
        success: true,
        webhook: ykProcessWebhook_(body)
      });
    } catch (error) {
      console.error('YooKassa webhook processing failed:', error);
      return ykJsonOutput_({
        success: false,
        error: 'Webhook processing failed.'
      });
    }
  }

  if (body.action !== 'create_yookassa_payment') return null;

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

/**
 * Processes a notification forwarded by the Cloudflare Worker.
 * The notification body itself is not trusted: the payment is reloaded
 * from the authenticated YooKassa API before any local state is changed.
 */
function ykProcessWebhook_(request) {
  var lock = LockService.getScriptLock();
  var acquiredLock = !lock.hasLock();

  if (acquiredLock) lock.waitLock(15000);

  try {
    return ykProcessWebhookLocked_(request);
  } finally {
    if (acquiredLock) lock.releaseLock();
  }
}


function ykProcessWebhookLocked_(request) {
  var properties = PropertiesService.getScriptProperties();
  var expectedToken = String(properties.getProperty('YK_WEBHOOK_SECRET') || '');
  var providedToken = String(request.webhook_token || '');

  if (!expectedToken || !ykConstantTimeEquals_(providedToken, expectedToken)) {
    throw new Error('Webhook authorization failed.');
  }

  var event = String(request.event || '').trim();
  var paymentId = String(request.payment_id || '').trim();
  var supportedEvents = [
    'payment.succeeded',
    'payment.canceled',
    'payment.waiting_for_capture'
  ];

  if (supportedEvents.indexOf(event) === -1) {
    throw new Error('Unsupported YooKassa webhook event.');
  }

  if (!/^[A-Za-z0-9-]{20,80}$/.test(paymentId)) {
    throw new Error('Invalid YooKassa payment ID.');
  }

  var config = ykGetConfig_();
  var sheet = ykGetPaymentsSheet_(config);
  var metaSheet = ykGetPaymentMetaSheet_(config);
  var paymentRowNumber = ykFindPaymentRowByPaymentId_(sheet, paymentId);

  if (!paymentRowNumber) {
    throw new Error('Webhook payment does not match a local order.');
  }

  var row = sheet.getRange(
    paymentRowNumber, 1, 1, YK_PAYMENT_HEADERS_.length
  ).getValues()[0];

  var expectedOrderId = String(row[YK_PAYMENT_COLUMN_.orderId] || '');
  var expectedRequestId = String(row[YK_PAYMENT_COLUMN_.requestId] || '');
  var expectedAmount = Number(row[YK_PAYMENT_COLUMN_.amount]);
  var expectedCurrency = String(row[YK_PAYMENT_COLUMN_.currency] || '');
  var paymentMeta = ykGetPaymentMeta_(metaSheet, expectedOrderId);
  var rowIsTestPayment = paymentMeta.testMode;

  if (!expectedOrderId || !expectedRequestId || !rowIsTestPayment) {
    throw new Error('Local payment record is incomplete or is not a test payment.');
  }

  // Never trust the event payload's status, amount, metadata or paid flag.
  var payment = ykApiRequest_(
    'get', '/payments/' + encodeURIComponent(paymentId), null, null, config
  );

  var actualAmount = payment.amount ? Number(payment.amount.value) : NaN;
  var amountMatches = Number.isFinite(actualAmount) &&
    actualAmount.toFixed(2) === expectedAmount.toFixed(2) &&
    payment.amount.currency === expectedCurrency;

  if (String(payment.id || '') !== paymentId ||
      !payment.metadata ||
      String(payment.metadata.order_id || '') !== expectedOrderId ||
      String(payment.metadata.request_id || '') !== expectedRequestId ||
      !amountMatches ||
      payment.test !== true) {
    throw new Error('Authenticated YooKassa payment does not match the stored order.');
  }

  var providerStatus = String(payment.status || '');
  var paidAt = payment.captured_at ? new Date(payment.captured_at) : new Date();

  if (providerStatus !== 'canceled' && !paymentMeta.stockManaged) {
    throw new Error(
      'Незавершённый платёж создан до включения складского учёта. ' +
      'Отмените его или выполните ручную сверку перед обработкой.'
    );
  }

  if (providerStatus === 'succeeded') {
    if (payment.paid !== true) {
      throw new Error('YooKassa reports succeeded without paid=true.');
    }

    sheet.getRange(
      paymentRowNumber, YK_PAYMENT_COLUMN_.providerStatus + 1
    ).setValue('succeeded');
    ykSetPaymentMeta_(metaSheet, expectedOrderId, {
      paidAt: paidAt,
      lastError: ''
    });
    ykSetPaymentStatusFormula_(sheet, paymentRowNumber);

    // Process payment notifications and buyer receipt independently of the
    // regular inquiry sheet. Per-channel markers prevent duplicate sends.
    ykProcessSuccessfulPayment_(
      config, sheet, paymentRowNumber, paidAt
    );

    return {
      event: event,
      payment_id: paymentId,
      status: 'succeeded',
      processed: true
    };
  }

  if (providerStatus === 'canceled') {
    sheet.getRange(
      paymentRowNumber, YK_PAYMENT_COLUMN_.providerStatus + 1
    ).setValue('canceled');
    if (paymentMeta.stockManaged) {
      updateStockReservationStatus_(expectedOrderId, 'Освобождён');
    }
    ykSetPaymentMeta_(metaSheet, expectedOrderId, {
      paidAt: '',
      lastError: ''
    });
    ykSetPaymentStatusFormula_(sheet, paymentRowNumber);

    return {
      event: event,
      payment_id: paymentId,
      status: 'canceled',
      processed: true
    };
  }

  if (providerStatus === 'pending' || providerStatus === 'waiting_for_capture') {
    sheet.getRange(
      paymentRowNumber, YK_PAYMENT_COLUMN_.providerStatus + 1
    ).setValue(providerStatus);
    ykSetPaymentStatusFormula_(sheet, paymentRowNumber);

    // If YooKassa notified us about a terminal event but its authenticated
    // API still returns a non-terminal state, ask YooKassa to retry delivery.
    if (event === 'payment.succeeded' || event === 'payment.canceled') {
      throw new Error('Webhook event and current YooKassa payment state are not synchronized yet.');
    }

    return {
      event: event,
      payment_id: paymentId,
      status: providerStatus,
      processed: true
    };
  }

  throw new Error('Unexpected YooKassa payment status: ' + providerStatus);
}


/**
 * Returns the private technical sheet used to keep operational fields out of
 * the visible payment register. The data is keyed by the stable order ID.
 */
function ykGetPaymentMetaSheet_(config) {
  var spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  var sheet = spreadsheet.getSheetByName(YK_PAYMENT_META_SHEET_NAME_);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(YK_PAYMENT_META_SHEET_NAME_);
    sheet.getRange(1, 1, 1, YK_PAYMENT_META_HEADERS_.length)
      .setValues([YK_PAYMENT_META_HEADERS_]);
    sheet.setFrozenRows(1);
    sheet.hideSheet();
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, YK_PAYMENT_META_HEADERS_.length)
      .setValues([YK_PAYMENT_META_HEADERS_]);
  } else {
    var legacyWidth = YK_PAYMENT_META_HEADERS_.length - 1;
    var headers = sheet.getRange(1, 1, 1, legacyWidth)
      .getDisplayValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    var valid = YK_PAYMENT_META_HEADERS_.slice(0, legacyWidth).every(function(header, index) {
      return headers[index] === header;
    });
    if (!valid) {
      throw new Error('Структура скрытого листа технических данных платежей не распознана. Данные не изменены.');
    }

    var stockHeader = String(
      sheet.getRange(1, YK_PAYMENT_META_HEADERS_.length).getDisplayValue() || ''
    ).trim();
    if (!stockHeader) {
      sheet.getRange(1, YK_PAYMENT_META_HEADERS_.length)
        .setValue(YK_PAYMENT_META_HEADERS_[YK_PAYMENT_META_HEADERS_.length - 1]);
    } else if (stockHeader !== YK_PAYMENT_META_HEADERS_[YK_PAYMENT_META_HEADERS_.length - 1]) {
      throw new Error('Неизвестная структура колонки учёта склада в техническом листе платежей.');
    }

    if (sheet.getLastRow() > 1) {
      var range = sheet.getRange(2, 1, sheet.getLastRow() - 1, YK_PAYMENT_META_HEADERS_.length);
      var rows = range.getValues();
      var changed = false;
      rows.forEach(function(row) {
        if (row[YK_PAYMENT_META_COLUMN_.stockManaged] === '') {
          row[YK_PAYMENT_META_COLUMN_.stockManaged] = false;
          changed = true;
        }
      });
      if (changed) range.setValues(rows);
    }
  }

  sheet.hideSheet();
  return sheet;
}

function ykFindPaymentMetaRow_(metaSheet, orderId) {
  var lastRow = metaSheet.getLastRow();
  if (lastRow < 2 || !orderId) return 0;

  var match = metaSheet.getRange(
    2, YK_PAYMENT_META_COLUMN_.orderId + 1, lastRow - 1, 1
  ).createTextFinder(String(orderId))
    .matchCase(true)
    .matchEntireCell(true)
    .findNext();

  return match ? match.getRow() : 0;
}

function ykGetPaymentMeta_(metaSheet, orderId) {
  var rowNumber = ykFindPaymentMetaRow_(metaSheet, orderId);
  var values = rowNumber
    ? metaSheet.getRange(rowNumber, 1, 1, YK_PAYMENT_META_HEADERS_.length).getValues()[0]
    : [];

  return {
    row: rowNumber,
    orderId: String(orderId || ''),
    paidAt: values[YK_PAYMENT_META_COLUMN_.paidAt] || '',
    testMode: values[YK_PAYMENT_META_COLUMN_.testMode] === true ||
      String(values[YK_PAYMENT_META_COLUMN_.testMode]).toLowerCase() === 'true',
    cartItems: String(values[YK_PAYMENT_META_COLUMN_.cartItems] || ''),
    lastError: String(values[YK_PAYMENT_META_COLUMN_.lastError] || ''),
    orderSyncStatus: String(values[YK_PAYMENT_META_COLUMN_.orderSyncStatus] || ''),
    stockManaged: values[YK_PAYMENT_META_COLUMN_.stockManaged] === true ||
      String(values[YK_PAYMENT_META_COLUMN_.stockManaged]).toLowerCase() === 'true'
  };
}

function ykSetPaymentMeta_(metaSheet, orderId, updates) {
  var id = String(orderId || '').trim();
  if (!id) throw new Error('Нельзя сохранить технические данные платежа без ID заказа.');

  var rowNumber = ykFindPaymentMetaRow_(metaSheet, id);
  var values = rowNumber
    ? metaSheet.getRange(rowNumber, 1, 1, YK_PAYMENT_META_HEADERS_.length).getValues()[0]
    : [id, '', true, '', '', '', false];
  var fields = {
    paidAt: YK_PAYMENT_META_COLUMN_.paidAt,
    testMode: YK_PAYMENT_META_COLUMN_.testMode,
    cartItems: YK_PAYMENT_META_COLUMN_.cartItems,
    lastError: YK_PAYMENT_META_COLUMN_.lastError,
    orderSyncStatus: YK_PAYMENT_META_COLUMN_.orderSyncStatus,
    stockManaged: YK_PAYMENT_META_COLUMN_.stockManaged
  };

  Object.keys(fields).forEach(function(key) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      values[fields[key]] = updates[key] === null ? '' : updates[key];
    }
  });

  values[YK_PAYMENT_META_COLUMN_.orderId] = id;

  if (rowNumber) {
    metaSheet.getRange(rowNumber, 1, 1, YK_PAYMENT_META_HEADERS_.length)
      .setValues([values]);
  } else {
    metaSheet.appendRow(values);
  }
}

function ykLocalizeNotificationStatus_(status) {
  var value = String(status || '').trim();
  if (!value) return '';
  if (value === 'sent' || value === 'Отправлено') return 'Отправлено';
  if (value.indexOf('sending:') === 0) return 'Отправка: ' + value.slice('sending:'.length);
  if (value.indexOf('Отправка:') === 0) return value;
  if (value.indexOf('error:') === 0) return 'Ошибка: ' + value.slice('error:'.length).trim();
  if (value.indexOf('Ошибка:') === 0) return value;
  if (value.indexOf('skipped: existing payment before seller webhook notifications') === 0) {
    return 'Пропущено: платёж существовал до подключения уведомлений';
  }
  if (value.indexOf('skipped:') === 0) return 'Пропущено: ' + value.slice('skipped:'.length).trim();
  if (value.indexOf('Пропущено:') === 0) return value;
  return value;
}

/**
 * Finds a payment row by the provider-generated payment ID.
 */
function ykFindPaymentRowByPaymentId_(sheet, paymentId) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;

  var match = sheet.getRange(
    2,
    YK_PAYMENT_COLUMN_.paymentId + 1,
    lastRow - 1,
    1
  )
    .createTextFinder(paymentId)
    .matchCase(true)
    .matchEntireCell(true)
    .findNext();

  return match ? match.getRow() : 0;
}


/**
 * Compares the Worker-to-Apps-Script shared secret without an early
 * character-by-character exit.
 */
function ykConstantTimeEquals_(provided, expected) {
  var left = String(provided || '');
  var right = String(expected || '');
  if (!left || !right || left.length !== right.length) return false;

  var difference = 0;
  for (var i = 0; i < left.length; i += 1) {
    difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return difference === 0;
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
    var sheet = ykGetPaymentsSheet_(config);
    var metaSheet = ykGetPaymentMetaSheet_(config);
    var existing = ykFindPaymentByRequestId_(sheet, requestId, metaSheet);

    if (existing) {
      var sameOrder = existing.cartItems === ykBuildCartText_(cart) &&
        existing.customerName === customer.name &&
        existing.customerPhone === customer.phone &&
        existing.customerAddress === customer.address &&
        existing.customerComment === customer.comment &&
        existing.customerEmail === customer.email;

      if (!sameOrder) {
        throw ykPublicError_(
          'Идентификатор запроса уже использован. Обновите страницу и повторите попытку.'
        );
      }

      if (existing.paymentId && existing.confirmationUrl &&
          (existing.providerStatus === 'pending' || existing.providerStatus === 'waiting_for_capture')) {
        if (!existing.stockManaged) {
          throw ykPublicError_(
            'Этот платёж создан до включения складского учёта. Отмените незавершённый платёж и создайте новый заказ.'
          );
        }
        return ykPaymentResponse_(existing, true);
      }

      if (existing.providerStatus === 'succeeded') {
        return ykPaymentResponse_(existing, true);
      }

      if (existing.providerStatus === 'canceled') {
        throw ykPublicError_(
          'Этот платёж уже отменён. Обновите страницу и создайте новый тестовый платёж.'
        );
      }

      // Re-create/retry only after the stock has been reserved for this exact order.
      reserveStockForPayment_(existing.orderId, requestId, cart);
      ykSetPaymentMeta_(metaSheet, existing.orderId, {
        stockManaged: true,
        cartItems: ykBuildCartText_(cart)
      });

      return ykSendPayment_(
        config, sheet, existing.row, existing.orderId, existing.idempotenceKey,
        existing.statusToken, existing.amount, requestId
      );
    }

    var calculated = ykCalculateAmount_(cart, ykReadCatalog_(config));
    var orderId = Utilities.getUuid();
    var idempotenceKey = Utilities.getUuid();
    var statusToken = Utilities.getUuid() + Utilities.getUuid();

    var paymentRow = new Array(YK_PAYMENT_HEADERS_.length).fill('');
    paymentRow[YK_PAYMENT_COLUMN_.createdAt] = new Date();
    paymentRow[YK_PAYMENT_COLUMN_.orderComposition] =
      safeSheetText_(ykBuildOrderComposition_(calculated.items));
    paymentRow[YK_PAYMENT_COLUMN_.amount] = calculated.amount;
    paymentRow[YK_PAYMENT_COLUMN_.currency] = config.currency;
    paymentRow[YK_PAYMENT_COLUMN_.providerStatus] = 'creating';
    paymentRow[YK_PAYMENT_COLUMN_.customerName] = safeSheetText_(customer.name);
    paymentRow[YK_PAYMENT_COLUMN_.customerPhone] = safeSheetText_(customer.phone);
    paymentRow[YK_PAYMENT_COLUMN_.customerAddress] = safeSheetText_(customer.address);
    paymentRow[YK_PAYMENT_COLUMN_.customerComment] = safeSheetText_(customer.comment);
    paymentRow[YK_PAYMENT_COLUMN_.customerEmail] = customer.email;
    paymentRow[YK_PAYMENT_COLUMN_.orderId] = orderId;
    paymentRow[YK_PAYMENT_COLUMN_.requestId] = requestId;
    paymentRow[YK_PAYMENT_COLUMN_.idempotenceKey] = idempotenceKey;
    paymentRow[YK_PAYMENT_COLUMN_.statusToken] = statusToken;
    sheet.appendRow(paymentRow);

    ykSetPaymentMeta_(metaSheet, orderId, {
      testMode: true,
      cartItems: ykBuildCartText_(cart),
      paidAt: '',
      lastError: '',
      orderSyncStatus: '',
      stockManaged: false
    });

    // Payment creation cannot start until every requested unit is reserved.
    reserveStockForPayment_(orderId, requestId, cart);
    ykSetPaymentMeta_(metaSheet, orderId, { stockManaged: true });
    ykFormatPaymentsSheet_(sheet);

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
    row[YK_PAYMENT_COLUMN_.paymentId] = response.id;
    row[YK_PAYMENT_COLUMN_.providerStatus] = response.status || 'pending';
    row[YK_PAYMENT_COLUMN_.confirmationUrl] = response.confirmation.confirmation_url;
    sheet.getRange(rowNumber, 1, 1, YK_PAYMENT_HEADERS_.length).setValues([row]);

    var reservationExpiry = response.confirmation.expires_at || response.expires_at;
    if (reservationExpiry && typeof setStockReservationExpiry_ === 'function') {
      setStockReservationExpiry_(orderId, reservationExpiry);
    }

    ykSetPaymentMeta_(ykGetPaymentMetaSheet_(config), orderId, {
      paidAt: response.paid ? (response.captured_at || new Date()) : '',
      lastError: ''
    });
    ykSetPaymentStatusFormula_(sheet, rowNumber);

    if (response.status === 'succeeded' && response.paid === true) {
      var paidAt = response.captured_at || new Date();

      try {
        ykProcessSuccessfulPayment_(config, sheet, rowNumber, paidAt);
      } catch (processingError) {
        // The provider already confirmed payment. Keep the provider status intact;
        // the webhook/status reconciliation will retry the idempotent stock commit.
        console.error('Unable to process inventory/notifications for immediately paid YooKassa payment:', processingError);
      }
    } else if (response.status === 'canceled') {
      updateStockReservationStatus_(orderId, 'Освобождён');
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
    sheet.getRange(rowNumber, YK_PAYMENT_COLUMN_.providerStatus + 1).setValue('creation_failed');
    var paymentRow = sheet.getRange(rowNumber, 1, 1, YK_PAYMENT_HEADERS_.length).getValues()[0];
    ykSetPaymentMeta_(ykGetPaymentMetaSheet_(config), paymentRow[YK_PAYMENT_COLUMN_.orderId], {
      lastError: String(error.message || error).slice(0, 500)
    });
    ykSetPaymentStatusFormula_(sheet, rowNumber);
    throw ykPublicError_('Платёжный сервис временно недоступен. Попробуйте позже.');
  }
}

/**
 * Gives expired and legacy active reservations priority outside the regular
 * 20-payment reconciliation limit. Payment transitions are handled by the
 * existing authenticated status-refresh path.
 */
function processExpiredStockReservations() {
  var config = ykGetConfig_();
  var spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  var reservationSheet = getStockReservationsSheet_(spreadsheet, false);
  if (!reservationSheet || reservationSheet.getLastRow() < 2) return 0;

  var now = new Date();
  var orders = {};
  reservationSheet.getDataRange().getValues().slice(1).forEach(function(row) {
    if (String(row[4] || '') !== 'Активен') return;

    var orderId = String(row[0] || '').trim();
    if (!orderId) return;

    var expiryValue = row[6];
    var expiry = expiryValue ? new Date(expiryValue) : null;
    if (expiry && Number.isFinite(expiry.getTime()) && expiry > now) return;
    orders[orderId] = true;
  });

  var orderIds = Object.keys(orders);
  if (!orderIds.length) return 0;

  var paymentSheet = ykGetPaymentsSheet_(config);
  var paymentRows = paymentSheet.getDataRange().getValues();
  var checked = 0;

  orderIds.forEach(function(orderId) {
    var rowNumber = 0;
    for (var i = 1; i < paymentRows.length; i += 1) {
      if (String(paymentRows[i][YK_PAYMENT_COLUMN_.orderId] || '') === orderId) {
        rowNumber = i + 1;
        break;
      }
    }

    if (!rowNumber) {
      console.warn('Active stock reservation has no payment record:', orderId);
      return;
    }

    var row = paymentRows[rowNumber - 1];
    var paymentId = String(row[YK_PAYMENT_COLUMN_.paymentId] || '').trim();
    var status = String(row[YK_PAYMENT_COLUMN_.providerStatus] || '');

    try {
      if (!paymentId && status === 'creation_failed') {
        ykRetryFailedPaymentCreation_(config, paymentSheet, rowNumber);
      } else if (paymentId) {
        ykRefreshPaymentStatus_(config, paymentSheet, rowNumber, orderId);
      } else {
        console.warn('Active stock reservation is waiting for payment creation:', orderId);
      }
      checked += 1;
    } catch (error) {
      console.error('Expired stock reservation reconciliation failed:', orderId, error);
    }
  });

  return checked;
}


function ykPaymentResponse_(record, reused) {
  return {
    order_id: record.orderId,
    payment_id: record.paymentId,
    status: record.providerStatus,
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
 * Fallback reconciliation for payments whose webhook delivery or follow-up
 * processing was temporarily unavailable. The webhook remains the primary path.
 */
function ykReconcilePendingPayments_() {
  var config = ykGetConfig_();
  var sheet = ykGetPaymentsSheet_(config);
  var metaSheet = ykGetPaymentMetaSheet_(config);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return;

  var checked = 0;
  for (var i = values.length - 1; i >= 1 && checked < 20; i -= 1) {
    var paymentId = String(values[i][YK_PAYMENT_COLUMN_.paymentId] || '');
    var status = String(values[i][YK_PAYMENT_COLUMN_.providerStatus] || '');
    var orderId = String(values[i][YK_PAYMENT_COLUMN_.orderId] || '');
    var paymentMeta = ykGetPaymentMeta_(metaSheet, orderId);
    var receiptStatus = String(values[i][YK_PAYMENT_COLUMN_.receiptEmailStatus] || '');
    var telegramStatus = String(values[i][YK_PAYMENT_COLUMN_.sellerTelegramStatus] || '');
    var sellerEmailStatus = String(values[i][YK_PAYMENT_COLUMN_.sellerEmailStatus] || '');
    var needsReceipt = status === 'succeeded' && ykShouldRetryReceiptEmail_(receiptStatus);
    var needsSellerTelegram = status === 'succeeded' && ykShouldRetryReceiptEmail_(telegramStatus);
    var needsSellerEmail = status === 'succeeded' && ykShouldRetryReceiptEmail_(sellerEmailStatus);
    var needsStatusRefresh = status === 'pending' || status === 'waiting_for_capture';
    var needsCreationRetry = status === 'creation_failed' &&
      paymentMeta.stockManaged;

    if ((!paymentId && !needsCreationRetry) || (!needsReceipt &&
        !needsSellerTelegram && !needsSellerEmail && !needsStatusRefresh &&
        !needsCreationRetry)) {
      continue;
    }

    checked += 1;
    try {
      if (needsCreationRetry) {
        ykRetryFailedPaymentCreation_(config, sheet, i + 1);
      } else if (needsReceipt || needsSellerTelegram || needsSellerEmail) {
        ykProcessSuccessfulPayment_(
          config, sheet, i + 1, paymentMeta.paidAt || new Date()
        );
      } else {
        ykRefreshPaymentStatus_(config, sheet, i + 1, orderId);
      }
    } catch (error) {
      console.error('YooKassa payment status/notification check failed for ' + (paymentId || orderId) + ':', error);
      ykSetPaymentMeta_(metaSheet, orderId, {
        lastError: safeSheetText_(String(error.message || error).slice(0, 500))
      });
    }
  }

  // The regular queue is capped to avoid long trigger executions. Reconcile
  // expired/legacy active reservations separately so older orders cannot starve.
  try {
    processExpiredStockReservations();
  } catch (error) {
    console.error('Expired stock reservation reconciliation failed:', error);
  }

  try {
    ykReconcilePendingRefunds_(config);
  } catch (error) {
    console.error('YooKassa refund reconciliation failed:', error);
  }
}



/**
 * Registers a return after the seller has physically received and inspected
 * the goods. The refund is sent to YooKassa; stock is restored only after the
 * provider confirms refund status "succeeded".
 *
 * Run from the Apps Script editor, never from the public Web App API:
 * ykCreatePaymentReturn('ORDER_ID', [{ id: 'air-one', quantity: 1 }], 'Причина возврата');
 */
function ykCreatePaymentReturn(orderId, requestedItems, reason) {
  var config = ykGetConfig_();
  var validOrderId = String(orderId || '').trim();
  var returnReason = String(reason || '').trim();

  if (!validOrderId || validOrderId.length > 100) {
    throw new Error('Укажите корректный ID онлайн-заказа.');
  }
  if (!returnReason || returnReason.length > 500) {
    throw new Error('Укажите причину возврата длиной не более 500 символов.');
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var paymentSheet = ykGetPaymentsSheet_(config);
    var paymentRowNumber = ykFindPaymentRowByOrderId_(paymentSheet, validOrderId);
    if (!paymentRowNumber) throw new Error('Онлайн-заказ не найден.');

    var paymentRow = paymentSheet.getRange(
      paymentRowNumber, 1, 1, YK_PAYMENT_HEADERS_.length
    ).getValues()[0];
    var paymentId = String(paymentRow[YK_PAYMENT_COLUMN_.paymentId] || '').trim();
    var paymentStatus = String(paymentRow[YK_PAYMENT_COLUMN_.providerStatus] || '');
    var paymentAmount = Number(paymentRow[YK_PAYMENT_COLUMN_.amount]);
    var currency = String(paymentRow[YK_PAYMENT_COLUMN_.currency] || '');
    var requestId = String(paymentRow[YK_PAYMENT_COLUMN_.requestId] || '');

    if (!paymentId || paymentStatus !== 'succeeded' || !Number.isFinite(paymentAmount) ||
        paymentAmount <= 0 || !requestId) {
      throw new Error('Возврат возможен только для подтверждённого успешного платежа.');
    }

    var paymentMeta = ykGetPaymentMeta_(
      ykGetPaymentMetaSheet_(config), validOrderId
    );
    if (!paymentMeta.stockManaged) {
      throw new Error(
        'Для этого платежа складской учёт не включён. Автоматический возврат остатков невозможен.'
      );
    }

    var providerPayment = ykApiRequest_(
      'get', '/payments/' + encodeURIComponent(paymentId), null, null, config
    );
    var amountMatches = providerPayment.amount &&
      Number(providerPayment.amount.value).toFixed(2) === paymentAmount.toFixed(2) &&
      providerPayment.amount.currency === currency;

    if (String(providerPayment.id || '') !== paymentId ||
        providerPayment.status !== 'succeeded' ||
        providerPayment.paid !== true ||
        providerPayment.test !== true ||
        !providerPayment.metadata ||
        String(providerPayment.metadata.order_id || '') !== validOrderId ||
        String(providerPayment.metadata.request_id || '') !== requestId ||
        !amountMatches) {
      throw new Error('Платёж не прошёл повторную проверку в API YooKassa. Возврат не создан.');
    }

    var originalItems = ykGetPaymentOrderItems_(paymentRow);
    var returnSheet = ykGetReturnsSheet_(config, true);
    var providerRefunds = ykGetProviderRefunds_(config, paymentId);

    // Reconcile refunds already known to this register. An unregistered refund
    // created manually in the YooKassa dashboard blocks automatic processing.
    var providerRefundSummary = ykReconcileKnownProviderRefunds_(
      returnSheet, validOrderId, paymentId, providerRefunds
    );

    var alreadyReturned = ykCollectReturnedQuantities_(returnSheet, validOrderId);
    var returnItems = ykValidateReturnItems_(
      requestedItems, originalItems, alreadyReturned
    );
    var refundAmount = ykCalculateReturnAmount_(returnItems);
    var unsubmittedAmount = ykGetUnsubmittedReturnAmount_(returnSheet, validOrderId);
    var availableRefundAmount = Math.round(
      (paymentAmount - providerRefundSummary.reservedAmount - unsubmittedAmount) * 100
    ) / 100;

    if (refundAmount <= 0 || refundAmount > availableRefundAmount + 0.001) {
      throw new Error(
        'Сумма возврата превышает оставшуюся сумму платежа. Доступно: ' +
        availableRefundAmount.toFixed(2) + ' ' + currency + '.'
      );
    }

    var remainingAfterReturn = Math.round(
      (availableRefundAmount - refundAmount) * 100
    ) / 100;
    if ((refundAmount < 1 && remainingAfterReturn > 0) ||
        (remainingAfterReturn > 0 && remainingAfterReturn < 1)) {
      throw new Error(
        'ЮKassa требует, чтобы частичный возврат был не меньше 1 RUB, ' +
        'а после него оставалось не меньше 1 RUB либо 0 RUB.'
      );
    }

    var returnId = Utilities.getUuid();
    var idempotenceKey = Utilities.getUuid();
    var now = new Date();
    var newRow = [
      returnId,
      validOrderId,
      paymentId,
      '',
      refundAmount.toFixed(2),
      currency,
      safeSheetText_(ykBuildOrderComposition_(returnItems)),
      safeSheetText_(returnReason),
      'creating',
      'Принят и проверен',
      'Ожидает подтверждения YooKassa',
      idempotenceKey,
      now,
      now,
      ''
    ];

    returnSheet.appendRow(newRow);
    SpreadsheetApp.flush();

    return ykSubmitPaymentReturn_(config, returnSheet, returnSheet.getLastRow());
  } finally {
    lock.releaseLock();
  }
}


/**
 * No-argument admin entry point for Apps Script Editor.
 * Set YK_RETURN_ORDER_ID, YK_RETURN_ITEMS_JSON and YK_RETURN_REASON
 * in Script Properties, then run this function.
 */
function ykCreatePaymentReturnFromScriptProperties() {
  var properties = PropertiesService.getScriptProperties();
  var orderId = String(properties.getProperty('YK_RETURN_ORDER_ID') || '').trim();
  var itemsJson = String(properties.getProperty('YK_RETURN_ITEMS_JSON') || '').trim();
  var reason = String(properties.getProperty('YK_RETURN_REASON') || '').trim();

  if (!orderId || !itemsJson || !reason) {
    throw new Error(
      'Задайте YK_RETURN_ORDER_ID, YK_RETURN_ITEMS_JSON и YK_RETURN_REASON в Script Properties.'
    );
  }

  var items;
  try {
    items = JSON.parse(itemsJson);
  } catch (error) {
    throw new Error('YK_RETURN_ITEMS_JSON содержит некорректный JSON.');
  }

  var result = ykCreatePaymentReturn(orderId, items, reason);
  properties.deleteProperty('YK_RETURN_ORDER_ID');
  properties.deleteProperty('YK_RETURN_ITEMS_JSON');
  properties.deleteProperty('YK_RETURN_REASON');
  Logger.log('Возврат: ' + JSON.stringify(result));
  return result;
}


/**
 * No-argument retry entry point for Apps Script Editor.
 * Set YK_RETURN_ID to a value from the "Возвраты онлайн" sheet.
 */
function ykRetryPaymentReturnFromScriptProperties() {
  var properties = PropertiesService.getScriptProperties();
  var returnId = String(properties.getProperty('YK_RETURN_ID') || '').trim();
  if (!returnId) {
    throw new Error('Задайте YK_RETURN_ID в Script Properties.');
  }

  var result = ykRetryPaymentReturn(returnId);
  properties.deleteProperty('YK_RETURN_ID');
  Logger.log('Результат повторной обработки возврата: ' + JSON.stringify(result));
  return result;
}


/**
 * Retries or refreshes one return by its saved ID. The original idempotence
 * key is reused, so an uncertain network response cannot create a duplicate.
 */
function ykRetryPaymentReturn(returnId) {
  var config = ykGetConfig_();
  var validReturnId = String(returnId || '').trim();
  if (!validReturnId) throw new Error('Укажите ID возврата.');

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var sheet = ykGetReturnsSheet_(config, false);
    if (!sheet) throw new Error('Лист «Возвраты онлайн» не найден.');

    var rowNumber = ykFindReturnRowById_(sheet, validReturnId);
    if (!rowNumber) throw new Error('Возврат не найден.');

    var record = ykReadReturnRow_(sheet, rowNumber);
    if (record.refundStatus === 'succeeded') {
      ykRestoreReturnedStockForRow_(sheet, rowNumber);
      return ykReturnResult_(sheet, rowNumber);
    }
    if (record.refundStatus === 'canceled' || record.refundStatus === 'rejected') {
      throw new Error(
        'Возврат отклонён или отменён YooKassa. Проверьте причину в листе «Возвраты онлайн»; ' +
        'автоматическое повторение запрещено.'
      );
    }

    if (record.refundId) {
      var refund = ykApiRequest_(
        'get', '/refunds/' + encodeURIComponent(record.refundId), null, null, config
      );
      ykApplyPaymentReturnResult_(sheet, rowNumber, refund);
      return ykReturnResult_(sheet, rowNumber);
    }

    return ykSubmitPaymentReturn_(config, sheet, rowNumber);
  } finally {
    lock.releaseLock();
  }
}


function ykGetReturnsSheet_(config, createIfMissing) {
  var spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  var sheet = spreadsheet.getSheetByName(YK_RETURN_SHEET_NAME_);

  if (!sheet && !createIfMissing) return null;
  if (!sheet) {
    sheet = spreadsheet.insertSheet(YK_RETURN_SHEET_NAME_);
    sheet.getRange(1, 1, 1, YK_RETURN_HEADERS_.length)
      .setValues([YK_RETURN_HEADERS_]);
    sheet.setFrozenRows(1);
    sheet.getRange(2, YK_RETURN_COLUMN_.amount + 1, Math.max(sheet.getMaxRows() - 1, 1), 1)
      .setNumberFormat('#,##0.00');
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, YK_RETURN_HEADERS_.length)
      .setValues([YK_RETURN_HEADERS_]);
    sheet.setFrozenRows(1);
    return sheet;
  }

  var actual = sheet.getRange(1, 1, 1, YK_RETURN_HEADERS_.length)
    .getDisplayValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  if (!YK_RETURN_HEADERS_.every(function(header, index) {
    return actual[index] === header;
  })) {
    throw new Error(
      'Структура листа «Возвраты онлайн» не распознана. Данные не изменены.'
    );
  }
  return sheet;
}


function ykFindPaymentRowByOrderId_(sheet, orderId) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;

  var match = sheet.getRange(
    2, YK_PAYMENT_COLUMN_.orderId + 1, lastRow - 1, 1
  ).createTextFinder(String(orderId))
    .matchCase(true)
    .matchEntireCell(true)
    .findNext();

  return match ? match.getRow() : 0;
}


function ykFindReturnRowById_(sheet, returnId) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;

  var match = sheet.getRange(
    2, YK_RETURN_COLUMN_.returnId + 1, lastRow - 1, 1
  ).createTextFinder(String(returnId))
    .matchCase(true)
    .matchEntireCell(true)
    .findNext();

  return match ? match.getRow() : 0;
}


function ykReadReturnRow_(sheet, rowNumber) {
  var values = sheet.getRange(
    rowNumber, 1, 1, YK_RETURN_HEADERS_.length
  ).getValues()[0];

  return {
    returnId: String(values[YK_RETURN_COLUMN_.returnId] || ''),
    orderId: String(values[YK_RETURN_COLUMN_.orderId] || ''),
    paymentId: String(values[YK_RETURN_COLUMN_.paymentId] || ''),
    refundId: String(values[YK_RETURN_COLUMN_.refundId] || ''),
    amount: Number(values[YK_RETURN_COLUMN_.amount]),
    currency: String(values[YK_RETURN_COLUMN_.currency] || ''),
    composition: String(values[YK_RETURN_COLUMN_.composition] || ''),
    reason: String(values[YK_RETURN_COLUMN_.reason] || ''),
    refundStatus: String(values[YK_RETURN_COLUMN_.refundStatus] || ''),
    physicalReturn: String(values[YK_RETURN_COLUMN_.physicalReturn] || ''),
    stockStatus: String(values[YK_RETURN_COLUMN_.stockStatus] || ''),
    idempotenceKey: String(values[YK_RETURN_COLUMN_.idempotenceKey] || '')
  };
}


function ykUpdateReturnRow_(sheet, rowNumber, updates) {
  var values = sheet.getRange(
    rowNumber, 1, 1, YK_RETURN_HEADERS_.length
  ).getValues()[0];
  var fields = {
    refundId: YK_RETURN_COLUMN_.refundId,
    refundStatus: YK_RETURN_COLUMN_.refundStatus,
    stockStatus: YK_RETURN_COLUMN_.stockStatus,
    updatedAt: YK_RETURN_COLUMN_.updatedAt,
    lastError: YK_RETURN_COLUMN_.lastError
  };

  Object.keys(fields).forEach(function(key) {
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      values[fields[key]] = updates[key] === null ? '' : updates[key];
    }
  });

  values[YK_RETURN_COLUMN_.updatedAt] = new Date();
  sheet.getRange(rowNumber, 1, 1, YK_RETURN_HEADERS_.length)
    .setValues([values]);
  SpreadsheetApp.flush();
}


function ykGetProviderRefunds_(config, paymentId) {
  var results = [];
  var cursor = '';
  var pages = 0;

  do {
    var query = '?payment_id=' + encodeURIComponent(paymentId) + '&limit=100';
    if (cursor) query += '&cursor=' + encodeURIComponent(cursor);

    var response = ykApiRequest_('get', '/refunds' + query, null, null, config);
    if (!response || !Array.isArray(response.items)) {
      throw new Error('ЮKassa вернула некорректный список возвратов.');
    }

    results = results.concat(response.items);
    cursor = String(response.next_cursor || '');
    pages += 1;

    if (pages >= 20 && cursor) {
      throw new Error('Список возвратов превышает безопасный лимит сверки. Требуется ручная проверка.');
    }
  } while (cursor);

  return results;
}


function ykReconcileKnownProviderRefunds_(sheet, orderId, paymentId, refunds) {
  var values = sheet.getDataRange().getValues();
  var rowsByReturnId = {};
  var rowsByRefundId = {};

  for (var i = 1; i < values.length; i += 1) {
    if (String(values[i][YK_RETURN_COLUMN_.orderId] || '') !== orderId) continue;

    var returnId = String(values[i][YK_RETURN_COLUMN_.returnId] || '');
    var refundId = String(values[i][YK_RETURN_COLUMN_.refundId] || '');
    if (returnId) rowsByReturnId[returnId] = i + 1;
    if (refundId) rowsByRefundId[refundId] = i + 1;
  }

  var reservedAmount = 0;
  refunds.forEach(function(refund) {
    if (String(refund.payment_id || '') !== paymentId) {
      throw new Error('В списке YooKassa обнаружен возврат, связанный с другим платежом.');
    }

    var metadataReturnId = refund.metadata
      ? String(refund.metadata.return_id || '')
      : '';
    var rowNumber = rowsByRefundId[String(refund.id || '')] ||
      (metadataReturnId ? rowsByReturnId[metadataReturnId] : 0);

    if (!rowNumber) {
      throw new Error(
        'Для платежа уже существует возврат YooKassa, отсутствующий в листе «Возвраты онлайн» ' +
        '(ID: ' + String(refund.id || 'неизвестен') + '). Сначала выполните ручную сверку.'
      );
    }

    var record = ykReadReturnRow_(sheet, rowNumber);
    var amountMatches = refund.amount &&
      Number(refund.amount.value).toFixed(2) === record.amount.toFixed(2) &&
      String(refund.amount.currency || '') === record.currency;

    if (record.paymentId !== paymentId || !amountMatches ||
        (metadataReturnId && metadataReturnId !== record.returnId)) {
      throw new Error('Возврат YooKassa не совпадает с локальной записью. Автоматическая обработка остановлена.');
    }

    ykApplyPaymentReturnResult_(sheet, rowNumber, refund);

    if (refund.status === 'pending' || refund.status === 'succeeded') {
      reservedAmount += Number(refund.amount.value);
    }
  });

  return {
    refunds: refunds,
    reservedAmount: Math.round(reservedAmount * 100) / 100
  };
}


function ykCollectReturnedQuantities_(sheet, orderId) {
  var returned = {};
  var values = sheet.getDataRange().getValues();

  for (var i = 1; i < values.length; i += 1) {
    if (String(values[i][YK_RETURN_COLUMN_.orderId] || '') !== orderId) continue;

    var composition = String(values[i][YK_RETURN_COLUMN_.composition] || '');
    if (!composition) continue;

    ykParseOrderComposition_(composition).forEach(function(item) {
      returned[item.id] = (returned[item.id] || 0) + item.quantity;
    });
  }

  return returned;
}


function ykValidateReturnItems_(requestedItems, originalItems, alreadyReturned) {
  if (!Array.isArray(requestedItems) || !requestedItems.length || requestedItems.length > 50) {
    throw new Error('Укажите от 1 до 50 возвращаемых товарных позиций.');
  }

  var originals = {};
  originalItems.forEach(function(item) {
    originals[item.id] = item;
  });

  var usedIds = {};
  var result = [];

  requestedItems.forEach(function(requested) {
    if (!requested || typeof requested !== 'object' || Array.isArray(requested)) {
      throw new Error('Некорректная позиция возврата.');
    }

    var id = String(requested.id || '').trim();
    var quantity = Number(requested.quantity);
    if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(id) ||
        !Number.isInteger(quantity) || quantity < 1 || usedIds[id]) {
      throw new Error('Некорректный ID или количество возвращаемого товара.');
    }

    var original = originals[id];
    if (!original) throw new Error('Товар ' + id + ' отсутствует в исходном онлайн-заказе.');

    var remaining = original.quantity - (alreadyReturned[id] || 0);
    if (quantity > remaining) {
      throw new Error(
        'Нельзя вернуть ' + quantity + ' шт. товара ' + id +
        ': по заказу осталось вернуть не более ' + Math.max(remaining, 0) + ' шт.'
      );
    }

    usedIds[id] = true;
    var unitPriceMinor = Math.round(original.unit_price * 100);
    var totalMinor = unitPriceMinor * quantity;
    result.push({
      id: id,
      name: original.name,
      quantity: quantity,
      unit_price: unitPriceMinor / 100,
      total: totalMinor / 100
    });
  });

  return result;
}


function ykCalculateReturnAmount_(items) {
  var totalMinor = items.reduce(function(sum, item) {
    return sum + Math.round(item.total * 100);
  }, 0);
  return totalMinor / 100;
}


function ykGetUnsubmittedReturnAmount_(sheet, orderId) {
  var values = sheet.getDataRange().getValues();
  var totalMinor = 0;

  for (var i = 1; i < values.length; i += 1) {
    if (String(values[i][YK_RETURN_COLUMN_.orderId] || '') !== orderId) continue;

    var refundId = String(values[i][YK_RETURN_COLUMN_.refundId] || '');
    var status = String(values[i][YK_RETURN_COLUMN_.refundStatus] || '');
    if (!refundId && (status === 'creating' || status === 'creation_failed')) {
      totalMinor += Math.round(Number(values[i][YK_RETURN_COLUMN_.amount]) * 100);
    }
  }

  return totalMinor / 100;
}


function ykSubmitPaymentReturn_(config, sheet, rowNumber) {
  var record = ykReadReturnRow_(sheet, rowNumber);

  if (record.refundId) {
    var existingRefund = ykApiRequest_(
      'get', '/refunds/' + encodeURIComponent(record.refundId), null, null, config
    );
    ykApplyPaymentReturnResult_(sheet, rowNumber, existingRefund);
    return ykReturnResult_(sheet, rowNumber);
  }

  var payload = {
    payment_id: record.paymentId,
    amount: {
      value: record.amount.toFixed(2),
      currency: record.currency
    },
    description: 'Возврат по заказу ' + record.orderId + '; возврат ' + record.returnId,
    metadata: {
      order_id: record.orderId,
      return_id: record.returnId
    }
  };

  try {
    var refund = ykApiRequest_(
      'post', '/refunds', payload, record.idempotenceKey, config
    );
    ykApplyPaymentReturnResult_(sheet, rowNumber, refund);
  } catch (error) {
    var httpStatus = Number(error && error.httpStatus || 0);
    var rejected = httpStatus >= 400 && httpStatus < 500 && httpStatus !== 429;

    ykUpdateReturnRow_(sheet, rowNumber, {
      refundStatus: rejected ? 'rejected' : 'creation_failed',
      stockStatus: rejected
        ? 'Требуется ручная проверка: YooKassa отклонила возврат'
        : 'Ожидает повторной отправки',
      lastError: safeSheetText_(String(error.message || error).slice(0, 500))
    });
  }

  return ykReturnResult_(sheet, rowNumber);
}


function ykApplyPaymentReturnResult_(sheet, rowNumber, refund) {
  var record = ykReadReturnRow_(sheet, rowNumber);
  var amountMatches = refund.amount &&
    Number(refund.amount.value).toFixed(2) === record.amount.toFixed(2) &&
    String(refund.amount.currency || '') === record.currency;

  if (!refund.id || String(refund.payment_id || '') !== record.paymentId ||
      !amountMatches ||
      ['pending', 'succeeded', 'canceled'].indexOf(String(refund.status || '')) === -1) {
    throw new Error('Ответ YooKassa по возврату не совпадает с локальной записью.');
  }

  if (refund.status === 'pending') {
    ykUpdateReturnRow_(sheet, rowNumber, {
      refundId: refund.id,
      refundStatus: 'pending',
      stockStatus: 'Ожидает подтверждения YooKassa',
      lastError: ''
    });
    return;
  }

  if (refund.status === 'canceled') {
    var cancellation = refund.cancellation_details
      ? String(refund.cancellation_details.party || '') + ': ' +
        String(refund.cancellation_details.reason || '')
      : 'Причина не указана';

    ykUpdateReturnRow_(sheet, rowNumber, {
      refundId: refund.id,
      refundStatus: 'canceled',
      stockStatus: 'Не восстановлен: требуется ручная проверка',
      lastError: safeSheetText_(cancellation)
    });
    return;
  }

  ykUpdateReturnRow_(sheet, rowNumber, {
    refundId: refund.id,
    refundStatus: 'succeeded',
    stockStatus: 'Восстановление остатка',
    lastError: ''
  });

  try {
    ykRestoreReturnedStockForRow_(sheet, rowNumber);
  } catch (error) {
    ykUpdateReturnRow_(sheet, rowNumber, {
      stockStatus: 'Ошибка восстановления: требуется повторная обработка',
      lastError: safeSheetText_(String(error.message || error).slice(0, 500))
    });
  }
}


function ykRestoreReturnedStockForRow_(sheet, rowNumber) {
  var record = ykReadReturnRow_(sheet, rowNumber);
  if (record.refundStatus !== 'succeeded') {
    throw new Error('Физический остаток можно восстановить только после успешного возврата денег.');
  }
  if (record.stockStatus === 'Восстановлен') return;

  var items = ykParseOrderComposition_(record.composition);
  ykRestoreReturnedStock_(record.returnId, items);

  ykUpdateReturnRow_(sheet, rowNumber, {
    stockStatus: 'Восстановлен',
    lastError: ''
  });
}


function ykRestoreReturnedStock_(returnId, items) {
  items.forEach(function(item) {
    ykApplyReturnStockMovement_(returnId, item);
  });
}


function ykApplyReturnStockMovement_(returnId, item) {
  var spreadsheet = getSpreadsheet_();
  var movements = getStockMovementsSheet_(spreadsheet, true);
  var operationId = 'return:' + returnId + ':' + item.id;
  var lastRow = movements.getLastRow();
  var movementRow = 0;

  if (lastRow >= 2) {
    var match = movements.getRange(2, 1, lastRow - 1, 1)
      .createTextFinder(operationId)
      .matchCase(true)
      .matchEntireCell(true)
      .findNext();
    if (match) movementRow = match.getRow();
  }

  var product = getInventorySnapshot_()[item.id];
  if (!product) throw new Error('Товар ' + item.id + ' отсутствует в текущем каталоге.');
  if (!Number.isInteger(item.quantity) || item.quantity < 1) {
    throw new Error('Некорректное количество для восстановления остатка.');
  }

  if (!movementRow) {
    movements.appendRow([
      operationId, returnId, 'return', item.id, item.quantity,
      product.stock, product.stock + item.quantity, 'Ожидает применения', new Date()
    ]);
    SpreadsheetApp.flush();
    movementRow = movements.getLastRow();
  }

  var movement = movements.getRange(movementRow, 1, 1, 9).getValues()[0];
  var beforeStock = Number(movement[5]);
  var afterStock = Number(movement[6]);

  if (Number(movement[4]) !== item.quantity ||
      String(movement[2] || '') !== 'return') {
    throw new Error('Запись возврата в журнале движения склада не совпадает с операцией.');
  }
  if (String(movement[7] || '') === 'Применено') return;

  product = getInventorySnapshot_()[item.id];
  if (product.stock === afterStock) {
    movements.getRange(movementRow, 8).setValue('Применено');
    SpreadsheetApp.flush();
    return;
  }
  if (product.stock !== beforeStock) {
    throw new Error(
      'Остаток товара ' + product.name +
      ' изменился во время возврата. Требуется ручная сверка.'
    );
  }

  spreadsheet.getSheetByName(CONFIG.CATALOG_SHEET_NAME)
    .getRange(product.rowNumber, product.stockColumn)
    .setValue(afterStock);
  SpreadsheetApp.flush();
  movements.getRange(movementRow, 8).setValue('Применено');
  SpreadsheetApp.flush();
}


function ykReturnResult_(sheet, rowNumber) {
  var record = ykReadReturnRow_(sheet, rowNumber);
  return {
    return_id: record.returnId,
    order_id: record.orderId,
    payment_id: record.paymentId,
    refund_id: record.refundId,
    amount: record.amount.toFixed(2),
    currency: record.currency,
    refund_status: record.refundStatus,
    stock_status: record.stockStatus
  };
}


/**
 * Reconciles pending refunds and resumes any stock restoration interrupted
 * after YooKassa already confirmed the refund.
 */
function ykReconcilePendingRefunds_(config) {
  var sheet = ykGetReturnsSheet_(config, false);
  if (!sheet || sheet.getLastRow() < 2) return 0;

  var lock = LockService.getScriptLock();
  var acquiredLock = !lock.hasLock();
  if (acquiredLock) lock.waitLock(15000);

  try {
    var values = sheet.getDataRange().getValues();
    var checked = 0;

    for (var i = values.length - 1; i >= 1 && checked < 20; i -= 1) {
      var rowNumber = i + 1;
      var record = ykReadReturnRow_(sheet, rowNumber);
      var shouldCheck = record.refundStatus === 'pending' ||
        record.refundStatus === 'creating' ||
        record.refundStatus === 'creation_failed' ||
        (record.refundStatus === 'succeeded' && record.stockStatus !== 'Восстановлен');

      if (!shouldCheck) continue;
      checked += 1;

      try {
        if (record.refundStatus === 'succeeded') {
          ykRestoreReturnedStockForRow_(sheet, rowNumber);
        } else if (record.refundId) {
          var refund = ykApiRequest_(
            'get', '/refunds/' + encodeURIComponent(record.refundId), null, null, config
          );
          ykApplyPaymentReturnResult_(sheet, rowNumber, refund);
        } else {
          ykSubmitPaymentReturn_(config, sheet, rowNumber);
        }
      } catch (error) {
        ykUpdateReturnRow_(sheet, rowNumber, {
          lastError: safeSheetText_(String(error.message || error).slice(0, 500))
        });
        console.error('Payment return reconciliation failed:', record.returnId, error);
      }
    }

    return checked;
  } finally {
    if (acquiredLock) lock.releaseLock();
  }
}

function ykRetryFailedPaymentCreation_(config, sheet, rowNumber) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var row = sheet.getRange(rowNumber, 1, 1, YK_PAYMENT_HEADERS_.length).getValues()[0];
    var status = String(row[YK_PAYMENT_COLUMN_.providerStatus] || '');
    var paymentId = String(row[YK_PAYMENT_COLUMN_.paymentId] || '');

    if (status !== 'creation_failed') return null;

    if (paymentId) {
      return ykRefreshPaymentStatus_(
        config, sheet, rowNumber, String(row[YK_PAYMENT_COLUMN_.orderId] || '')
      );
    }

    // Reusing the original Idempotence-Key returns the original payment if YooKassa
    // created it before the network response was lost.
    return ykSendPayment_(
      config,
      sheet,
      rowNumber,
      String(row[YK_PAYMENT_COLUMN_.orderId] || ''),
      String(row[YK_PAYMENT_COLUMN_.idempotenceKey] || ''),
      String(row[YK_PAYMENT_COLUMN_.statusToken] || ''),
      String(row[YK_PAYMENT_COLUMN_.amount] || ''),
      String(row[YK_PAYMENT_COLUMN_.requestId] || '')
    );
  } finally {
    lock.releaseLock();
  }
}

function installPaymentReconciliationTrigger() {
  ykInstallPaymentReconciliationTrigger_();
  Logger.log('Триггер сверки платежей установлен (интервал 5 минут) или уже существовал.');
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
  var metaSheet = ykGetPaymentMetaSheet_(config);
  var values = sheet.getDataRange().getValues();

  for (var i = 1; i < values.length; i += 1) {
    var row = values[i];
    if (String(row[YK_PAYMENT_COLUMN_.orderId]) !== validOrderId ||
        String(row[YK_PAYMENT_COLUMN_.statusToken]) !== validToken) continue;

    var status = String(row[YK_PAYMENT_COLUMN_.providerStatus] || 'pending');
    var paymentMeta = ykGetPaymentMeta_(metaSheet, validOrderId);
    if (row[YK_PAYMENT_COLUMN_.paymentId] &&
        status !== 'succeeded' && status !== 'canceled') {
      try {
        status = ykRefreshPaymentStatus_(config, sheet, i + 1, validOrderId);
      } catch (error) {
        console.error('YooKassa public status refresh failed:', error);
      }
    } else if (row[YK_PAYMENT_COLUMN_.paymentId] &&
               status === 'succeeded' &&
               (ykShouldRetryReceiptEmail_(
                  String(row[YK_PAYMENT_COLUMN_.receiptEmailStatus] || '')
                ) ||
                ykShouldRetryReceiptEmail_(
                  String(row[YK_PAYMENT_COLUMN_.sellerTelegramStatus] || '')
                ) ||
                ykShouldRetryReceiptEmail_(
                  String(row[YK_PAYMENT_COLUMN_.sellerEmailStatus] || '')
                ))) {
      try {
        ykProcessSuccessfulPayment_(
          config, sheet, i + 1, paymentMeta.paidAt || new Date()
        );
      } catch (error) {
        console.error('YooKassa payment notification/receipt retry failed:', error);
      }
    }

    var current = sheet.getRange(i + 1, 1, 1, YK_PAYMENT_HEADERS_.length).getValues()[0];
    return {
      success: true,
      payment: {
        order_id: validOrderId,
        status: status,
        amount: String(current[YK_PAYMENT_COLUMN_.amount]),
        currency: String(current[YK_PAYMENT_COLUMN_.currency])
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
  var lock = LockService.getScriptLock();
  var acquiredLock = !lock.hasLock();

  if (acquiredLock) lock.waitLock(15000);

  try {
    return ykRefreshPaymentStatusLocked_(config, sheet, rowNumber, expectedOrderId);
  } finally {
    if (acquiredLock) lock.releaseLock();
  }
}


function ykRefreshPaymentStatusLocked_(config, sheet, rowNumber, expectedOrderId) {
  var row = sheet.getRange(rowNumber, 1, 1, YK_PAYMENT_HEADERS_.length).getValues()[0];
  var metaSheet = ykGetPaymentMetaSheet_(config);
  var paymentMeta = ykGetPaymentMeta_(metaSheet, expectedOrderId);
  var paymentId = String(row[YK_PAYMENT_COLUMN_.paymentId] || '');
  var currentStatus = String(row[YK_PAYMENT_COLUMN_.providerStatus] || 'pending');

  if (!paymentId) {
    return currentStatus;
  }

  if (currentStatus === 'canceled') {
    if (paymentMeta.stockManaged) {
      updateStockReservationStatus_(expectedOrderId, 'Освобождён');
    }
    return currentStatus;
  }

  if (currentStatus === 'succeeded') {
    ykProcessSuccessfulPayment_(
      config, sheet, rowNumber, paymentMeta.paidAt || new Date()
    );
    return currentStatus;
  }

  if (!paymentMeta.stockManaged) {
    throw new Error(
      'Незавершённый платёж создан до включения складского учёта. ' +
      'Отмените его или выполните ручную сверку перед обработкой.'
    );
  }

  var payment = ykApiRequest_(
    'get', '/payments/' + encodeURIComponent(paymentId), null, null, config
  );

  var amountMatches = payment.amount &&
    Number(payment.amount.value).toFixed(2) === Number(row[YK_PAYMENT_COLUMN_.amount]).toFixed(2) &&
    payment.amount.currency === String(row[YK_PAYMENT_COLUMN_.currency]);

  if (!payment.metadata ||
      String(payment.metadata.order_id || '') !== expectedOrderId ||
      String(payment.metadata.request_id || '') !== String(row[YK_PAYMENT_COLUMN_.requestId] || '') ||
      !amountMatches ||
      payment.test !== true) {
    throw new Error('YooKassa payment verification failed.');
  }

  var providerExpiry = payment.confirmation && payment.confirmation.expires_at
    ? payment.confirmation.expires_at
    : payment.expires_at;
  if (providerExpiry && typeof setStockReservationExpiry_ === 'function') {
    setStockReservationExpiry_(expectedOrderId, providerExpiry);
  }

  var nextStatus = currentStatus;
  if (payment.status === 'succeeded' && payment.paid === true) {
    nextStatus = 'succeeded';
    var paidAt = payment.captured_at || new Date();

    ykSetPaymentMeta_(metaSheet, expectedOrderId, { paidAt: paidAt, lastError: '' });
    ykProcessSuccessfulPayment_(config, sheet, rowNumber, paidAt);
  } else if (payment.status === 'canceled') {
    nextStatus = 'canceled';
    if (paymentMeta.stockManaged) {
      updateStockReservationStatus_(expectedOrderId, 'Освобождён');
    }
    ykSetPaymentMeta_(metaSheet, expectedOrderId, { paidAt: '' });
  } else if (payment.status === 'waiting_for_capture') {
    nextStatus = 'waiting_for_capture';
  } else if (payment.status === 'pending') {
    nextStatus = 'pending';
  }

  if (nextStatus !== currentStatus) {
    sheet.getRange(rowNumber, YK_PAYMENT_COLUMN_.providerStatus + 1).setValue(nextStatus);
  }

  ykSetPaymentMeta_(metaSheet, expectedOrderId, { lastError: '' });
  return nextStatus;
}


/**
 * Processes a confirmed online payment without writing to the regular inquiry sheet.
 * The payment remains in "Оплачен онлайн"; buyer and seller notifications are
 * retried independently using their status columns.
 */
function ykProcessSuccessfulPayment_(config, paymentSheet, paymentRowNumber, paidAt) {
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
    var items = ykGetPaymentOrderItems_(row);
    var metaSheet = ykGetPaymentMetaSheet_(config);
    var orderId = String(row[YK_PAYMENT_COLUMN_.orderId] || '').trim();

    if (!orderId) {
      throw new Error('В платёжной записи отсутствует ID заказа.');
    }

    var paymentMeta = ykGetPaymentMeta_(metaSheet, orderId);
    var paidAtValue = paidAt || paymentMeta.paidAt || new Date();

    if (paymentMeta.stockManaged) {
      var reservedCart = ykParseCartText_(paymentMeta.cartItems);
      commitStockForOrder_(orderId, 'payment', reservedCart);
    }

    ykSetPaymentMeta_(metaSheet, orderId, {
      paidAt: paidAtValue,
      lastError: ''
    });

    paymentMeta.paidAt = paidAtValue;

    ykSendSellerOrderNotifications_(
      paymentSheet, paymentRowNumber, row, items, paidAtValue, paymentMeta
    );
    ykSendPaymentReceiptEmail_(
      paymentSheet, paymentRowNumber, row, items, paidAtValue
    );
  } catch (error) {
    try {
      var failedRow = paymentSheet.getRange(
        paymentRowNumber, 1, 1, YK_PAYMENT_HEADERS_.length
      ).getValues()[0];
      var failedOrderId = String(failedRow[YK_PAYMENT_COLUMN_.orderId] || '').trim();

      if (failedOrderId) {
        ykSetPaymentMeta_(ykGetPaymentMetaSheet_(config), failedOrderId, {
          lastError: String(error.message || error).slice(0, 400)
        });
      }
    } catch (writeError) {
      console.error('Unable to record YooKassa payment processing error:', writeError);
    }

    throw error;
  } finally {
    if (acquiredLock) lock.releaseLock();
  }
}


/**
 * Sends owner notifications for a successfully paid online order.
 * Telegram and owner email have independent state columns so a retry of one
 * channel does not resend a notification already accepted by the other.
 */
function ykSendSellerOrderNotifications_(paymentSheet, paymentRowNumber,
                                         paymentRow, items, paidAt, paymentMeta) {
  var order = {
    orderType: 'Оплата онлайн',
    orderId: String(paymentRow[YK_PAYMENT_COLUMN_.orderId] || ''),
    createdAt: paymentRow[YK_PAYMENT_COLUMN_.createdAt] || new Date(),
    items: items.map(function(item) {
      return {
        id: item.id,
        name: item.name,
        quantity: item.quantity,
        total: Number(item.total)
      };
    }),
    totalQuantity: items.reduce(function(total, item) {
      return total + Number(item.quantity);
    }, 0),
    total: Number(paymentRow[YK_PAYMENT_COLUMN_.amount]),
    name: String(paymentRow[YK_PAYMENT_COLUMN_.customerName] || ''),
    phone: String(paymentRow[YK_PAYMENT_COLUMN_.customerPhone] || ''),
    address: String(paymentRow[YK_PAYMENT_COLUMN_.customerAddress] || ''),
    comment: String(paymentRow[YK_PAYMENT_COLUMN_.customerComment] || ''),
    status: 'Оплачен',
    paymentMethod: 'ЮKassa',
    paymentStatus: paymentMeta && paymentMeta.testMode
      ? 'Успешно (тест)'
      : 'Успешно'
  };

  var channels = [
    {
      name: 'Telegram',
      column: YK_PAYMENT_COLUMN_.sellerTelegramStatus,
      sender: function() {
        if (typeof sendTelegramNotification !== 'function') {
          throw new Error('Не найдена функция Telegram-уведомлений.');
        }
        sendTelegramNotification(order);
      }
    },
    {
      name: 'Email',
      column: YK_PAYMENT_COLUMN_.sellerEmailStatus,
      sender: function() {
        if (typeof sendEmailNotification !== 'function') {
          throw new Error('Не найдена функция email-уведомлений.');
        }
        sendEmailNotification(order);
      }
    }
  ];

  channels.forEach(function(channel) {
    var currentStatus = String(
      paymentSheet.getRange(paymentRowNumber, channel.column + 1).getValue() || ''
    );

    if (!ykShouldRetryReceiptEmail_(currentStatus)) return;

    paymentSheet.getRange(
      paymentRowNumber, channel.column + 1
    ).setValue('Отправка: ' + new Date().toISOString());
    SpreadsheetApp.flush();

    try {
      channel.sender();
      paymentSheet.getRange(
        paymentRowNumber, channel.column + 1
      ).setValue('Отправлено');
    } catch (error) {
      var message = String(error && (error.message || error) || 'Unknown notification error');
      paymentSheet.getRange(
        paymentRowNumber, channel.column + 1
      ).setValue('Ошибка: ' + message.slice(0, 400));
      console.error(
        'YooKassa seller ' + channel.name + ' notification failed:',
        error
      );
    }
  });
}


/**
 * Returns whether an email or owner notification needs to be sent or retried.
 * If an execution stops while sending, the marker becomes retryable after 15 min.
 */
function ykShouldRetryReceiptEmail_(status) {
  var value = String(status || '').trim();
  if (value === 'sent' || value === 'Отправлено' ||
      value.indexOf('skipped:') === 0 || value.indexOf('Пропущено:') === 0) {
    return false;
  }

  var timestamp = '';
  if (value.indexOf('sending:') === 0) {
    timestamp = value.substring('sending:'.length);
  } else if (value.indexOf('Отправка:') === 0) {
    timestamp = value.substring('Отправка:'.length).trim();
  }

  if (timestamp) {
    var startedAt = new Date(timestamp).getTime();
    return !Number.isFinite(startedAt) || Date.now() - startedAt > 15 * 60 * 1000;
  }

  return true;
}

function ykFormatPaymentAmount_(value, currency) {
  var amount = Number(value);
  if (!Number.isFinite(amount)) throw new Error('Некорректная сумма для письма об оплате.');
  var formatted = amount.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return currency === 'RUB' ? formatted + ' ₽' : formatted + ' ' + currency;
}

function ykBuildPaymentReceiptEmail_(paymentRow, items, paidAt) {
  var customerName = String(paymentRow[YK_PAYMENT_COLUMN_.customerName] || '').trim();
  var orderId = String(paymentRow[YK_PAYMENT_COLUMN_.orderId] || '').trim();
  var currency = String(paymentRow[YK_PAYMENT_COLUMN_.currency] || 'RUB').trim();
  var lines = [
    'Здравствуйте' + (customerName ? ', ' + customerName : '') + '!',
    '',
    'Оплата вашего заказа прошла успешно.',
    '',
    'Тип заказа: Оплата онлайн',
    'Номер заказа: ' + orderId,
    '',
    'Состав заказа:'
  ];

  items.forEach(function(item) {
    lines.push(
      '• ' + item.name + ' × ' + item.quantity +
      ' — ' + ykFormatPaymentAmount_(item.total, currency)
    );
  });

  lines.push('');
  lines.push('Оплачено: ' + ykFormatPaymentAmount_(paymentRow[YK_PAYMENT_COLUMN_.amount], currency));
  if (paidAt) {
    lines.push(
      'Дата оплаты: ' + Utilities.formatDate(
        paidAt instanceof Date ? paidAt : new Date(paidAt),
        Session.getScriptTimeZone(),
        'dd.MM.yyyy HH:mm:ss'
      )
    );
  }
  lines.push('');
  lines.push('Спасибо за покупку!');
  lines.push('E-Hookah Service');
  return lines.join('\n');
}

/**
 * Sends one payment confirmation to the email address supplied by the buyer.
 * A per-payment state prevents repeat sends during normal status polling.
 */
function ykSendPaymentReceiptEmail_(paymentSheet, paymentRowNumber, paymentRow, items, paidAt) {
  var currentStatus = String(paymentRow[YK_PAYMENT_COLUMN_.receiptEmailStatus] || '');
  if (!ykShouldRetryReceiptEmail_(currentStatus)) return;

  var recipient = String(paymentRow[YK_PAYMENT_COLUMN_.customerEmail] || '').trim();
  if (!recipient) {
    paymentSheet.getRange(
      paymentRowNumber, YK_PAYMENT_COLUMN_.receiptEmailStatus + 1
    ).setValue('skipped: no email');
    return;
  }

  paymentSheet.getRange(
    paymentRowNumber, YK_PAYMENT_COLUMN_.receiptEmailStatus + 1
  ).setValue('sending:' + new Date().toISOString());

  var orderId = String(paymentRow[YK_PAYMENT_COLUMN_.orderId] || '').trim();
  try {
    MailApp.sendEmail({
      to: recipient,
      subject: '[Оплата онлайн] Заказ ' + orderId + ' оплачен успешно',
      body: ykBuildPaymentReceiptEmail_(paymentRow, items, paidAt),
      name: 'E-Hookah Service'
    });

    paymentSheet.getRange(
      paymentRowNumber, YK_PAYMENT_COLUMN_.receiptEmailStatus + 1
    ).setValue('sent');
  } catch (error) {
    var message = String(error && (error.message || error) || 'Unknown email error');
    paymentSheet.getRange(
      paymentRowNumber, YK_PAYMENT_COLUMN_.receiptEmailStatus + 1
    ).setValue('error: ' + message.slice(0, 400));
    console.error('YooKassa payment receipt email failed for ' + orderId + ':', error);
  }
}

/**
 * Reads the already-parsed, human-readable product snapshot stored in the sheet.
 */
function ykGetPaymentOrderItems_(paymentRow) {
  return ykParseOrderComposition_(String(paymentRow[YK_PAYMENT_COLUMN_.orderComposition] || ''));
}
function ykBuildOrderComposition_(items) {
  return items.map(function(item) {
    var itemName = String(item.name).replace(/[\r\n]+/g, ' ').trim();
    return itemName + ' [ID: ' + item.id + '] × ' + item.quantity +
      ' — ' + Number(item.unit_price).toFixed(2) + ' ₽/шт. = ' +
      Number(item.total).toFixed(2) + ' ₽';
  }).join('\n');
}
function ykParseOrderComposition_(value) {
  var lines=String(value||'').split(/\r?\n/).filter(function(line){return line.trim()!=='';});
  if(!lines.length)throw new Error('В записи платежа отсутствует состав заказа.');
  return lines.map(function(line){
    var match=line.match(/^(.*) \[ID: ([a-z0-9][a-z0-9_-]{0,62})\] × ([1-9]\d*) — (\d+(?:\.\d{1,2})?) ₽\/шт\. = (\d+(?:\.\d{1,2})?) ₽$/);
    if(!match)throw new Error('Не удалось разобрать состав заказа: '+line);
    var item={name:match[1],id:match[2],quantity:Number(match[3]),unit_price:Number(match[4]),total:Number(match[5])};
    if(!item.name||!Number.isInteger(item.quantity)||Math.round(item.unit_price*100)*item.quantity!==Math.round(item.total*100))throw new Error('Повреждены данные позиции заказа.');
    return item;
  });
}
function ykBuildCartText_(cart) {
  return cart.map(function(item){return String(item.id)+' × '+Number(item.quantity);}).join('; ');
}
function ykParseCartText_(value) {
  var text = String(value || '').trim();
  if (!text) return [];
  var items = text.split(';').map(function(part) {
    var match = part.trim().match(/^([a-z0-9][a-z0-9_-]{0,62})\s*×\s*([1-9]\d*)$/);
    if (!match) throw new Error('Не удалось разобрать сохранённый состав корзины: ' + part);
    return { id: match[1], quantity: Number(match[2]) };
  });
  return ykValidateCart_(items);
}

function ykParseLegacyCartJson_(value) {
  if(!value)return [];
  var parsed;
  try{parsed=JSON.parse(String(value));}catch(error){throw new Error('Не удалось прочитать старый состав корзины при миграции.');}
  if(!Array.isArray(parsed))throw new Error('Старое значение корзины имеет неверный формат.');
  return ykValidateCart_(parsed);
}
function ykParseLegacyOrderItemsJson_(value) {
  if(!value)return [];
  var parsed;
  try{parsed=JSON.parse(String(value));}catch(error){throw new Error('Не удалось прочитать старый снимок состава заказа при миграции.');}
  if(!Array.isArray(parsed))throw new Error('Старый снимок состава заказа имеет неверный формат.');
  return parsed.map(function(item){
    var result={id:String(item&&item.id||'').trim(),name:String(item&&item.name||'').trim(),quantity:Number(item&&item.quantity),unit_price:Number(item&&item.unit_price),total:Number(item&&item.total)};
    if(!result.id||!result.name||!Number.isInteger(result.quantity)||result.quantity<1||!Number.isFinite(result.unit_price)||!Number.isFinite(result.total)||Math.round(result.unit_price*100)*result.quantity!==Math.round(result.total*100))throw new Error('Старый снимок содержит некорректную позицию.');
    return result;
  });
}
function ykRebuildLegacyOrderItems_(cart,expectedAmount,config) {
  if(!cart.length)return [];
  var calculated=ykCalculateAmount_(cart,ykReadCatalog_(config),true);
  if(Number(calculated.amount).toFixed(2)!==Number(expectedAmount).toFixed(2))throw new Error('Старый платёж не содержит сохранённых цен, а текущий каталог уже отличается. Данные истории не изменены; состав этого платежа требует ручной проверки.');
  return calculated.items;
}

/**
 * Parses legacy JSON in memory, then stores readable values in the new columns.
 * No JSON is written back into the sheet.
 */
function ykMigratePaymentSheet_(sheet, oldHeaders, config) {
  var lastRow = sheet.getLastRow();
  var lastColumn = sheet.getLastColumn();
  var headers = oldHeaders.map(function(header) {
    return YK_PAYMENT_ENGLISH_TO_PREVIOUS_[header] || header;
  });
  var metaSheet = ykGetPaymentMetaSheet_(config);

  var knownHeaders = {};
  YK_PAYMENT_PREVIOUS_HEADERS_.concat(YK_PAYMENT_HEADERS_).concat([
    'Состав заказа',
    'Состав корзины (ID × количество)',
    'Дата оплаты',
    'Тестовый режим',
    'Последняя ошибка',
    'Статус переноса в «Заявка»',
    'Ручной статус',
    'Статус ЮKassa (служебный)',
    'Email клиента',
    'Статус письма об оплате',
    'Статус уведомления Telegram',
    'Статус уведомления Email'
  ]).forEach(function(header) { knownHeaders[header] = true; });

  for (var column = 0; column < headers.length; column += 1) {
    var header = headers[column];
    if (header && knownHeaders[header]) continue;
    if (lastRow > 1) {
      var columnValues = sheet.getRange(2, column + 1, lastRow - 1, 1).getValues();
      var hasData = columnValues.some(function(row) {
        return row[0] !== '' && row[0] !== null;
      });
      if (hasData) {
        throw new Error(
          'Миграция остановлена: в колонке "' + header +
          '" есть данные, которые не распознаны текущей версией. Данные не изменены.'
        );
      }
    }
  }

  var indexes = {};
  headers.forEach(function(header, index) {
    if (header) indexes[header] = index;
  });
  function read(record, field) {
    var index = indexes[field];
    return index === undefined ? '' : record[index];
  }

  var rows = lastRow > 1
    ? sheet.getRange(2, 1, lastRow - 1, lastColumn).getValues()
    : [];
  var metaEntries = [];

  var migratedRows = rows.map(function(record) {
    if (record.every(function(value) { return value === '' || value === null; })) {
      return new Array(YK_PAYMENT_HEADERS_.length).fill('');
    }

    var compositionText = String(read(record, 'Состав заказа') || '').trim();
    var compositionJson = read(record, 'Состав заказа (JSON)');
    var orderItems = [];

    if (compositionText) {
      orderItems = compositionText.charAt(0) === '['
        ? ykParseLegacyOrderItemsJson_(compositionText)
        : ykParseOrderComposition_(compositionText);
    } else {
      orderItems = ykParseLegacyOrderItemsJson_(compositionJson);
    }

    var cartText = String(read(record, 'Состав корзины (ID × количество)') || '').trim();
    var cart = cartText
      ? ykParseCartText_(cartText)
      : ykParseLegacyCartJson_(read(record, 'Корзина (JSON)'));

    if (!orderItems.length && cart.length) {
      orderItems = ykRebuildLegacyOrderItems_(cart, read(record, 'Сумма'), config);
    }
    if (!cart.length && orderItems.length) {
      cart = orderItems.map(function(item) {
        return { id: item.id, quantity: item.quantity };
      });
    }

    var displayStatus = String(read(record, 'Статус платежа') || 'pending')
      .trim()
      .toLowerCase();
    var providerStatus = String(read(record, 'Статус ЮKassa (служебный)') || '')
      .trim()
      .toLowerCase();

    // A legacy localized status could have been manually overridden.
    // Without a provider status it is not proof of payment.
    if (!providerStatus) {
      var legacyDisplayLabels = ['оплачен', 'ошибка оплаты', 'не оплачен'];
      providerStatus = legacyDisplayLabels.indexOf(displayStatus) !== -1
        ? 'pending'
        : displayStatus || 'pending';
    }

    var orderId = String(read(record, 'ID заказа') || '').trim();
    var paidAt = read(record, 'Дата оплаты');
    var testModeValue = read(record, 'Тестовый режим');
    var testMode = testModeValue === '' || testModeValue === null
      ? true
      : testModeValue === true || String(testModeValue).toLowerCase() === 'true';
    var lastError = String(read(record, 'Последняя ошибка') || '');
    var orderSyncStatus = String(read(record, 'Статус переноса в «Заявка»') || '');
    var email = String(read(record, 'Email клиента') || '').trim();
    var receiptStatus = String(read(record, 'Статус письма об оплате') || '').trim();

    if (!email && !receiptStatus && providerStatus === 'succeeded') {
      receiptStatus = 'skipped: legacy payment has no buyer email';
    }

    if (orderId) {
      metaEntries.push({
        orderId: orderId,
        paidAt: paidAt,
        testMode: testMode,
        cartItems: ykBuildCartText_(cart),
        lastError: lastError,
        orderSyncStatus: orderSyncStatus
      });
    }

    var row = new Array(YK_PAYMENT_HEADERS_.length).fill('');
    row[YK_PAYMENT_COLUMN_.createdAt] = read(record, 'Дата создания');
    row[YK_PAYMENT_COLUMN_.orderComposition] = orderItems.length
      ? ykBuildOrderComposition_(orderItems)
      : '';
    row[YK_PAYMENT_COLUMN_.amount] = read(record, 'Сумма');
    row[YK_PAYMENT_COLUMN_.currency] = read(record, 'Валюта');
    row[YK_PAYMENT_COLUMN_.status] = '';
    row[YK_PAYMENT_COLUMN_.customerName] = read(record, 'Имя клиента');
    row[YK_PAYMENT_COLUMN_.customerPhone] = read(record, 'Телефон клиента');
    row[YK_PAYMENT_COLUMN_.customerAddress] = read(record, 'Адрес клиента');
    row[YK_PAYMENT_COLUMN_.customerComment] = read(record, 'Комментарий клиента');
    row[YK_PAYMENT_COLUMN_.customerEmail] = email;
    row[YK_PAYMENT_COLUMN_.orderId] = orderId;
    row[YK_PAYMENT_COLUMN_.requestId] = read(record, 'ID запроса клиента');
    row[YK_PAYMENT_COLUMN_.idempotenceKey] = read(record, 'Ключ защиты от повторов');
    row[YK_PAYMENT_COLUMN_.paymentId] = read(record, 'ID платежа');
    row[YK_PAYMENT_COLUMN_.confirmationUrl] = read(record, 'Ссылка на оплату');
    row[YK_PAYMENT_COLUMN_.statusToken] = read(record, 'Токен проверки статуса');
    row[YK_PAYMENT_COLUMN_.providerStatus] = providerStatus;
    row[YK_PAYMENT_COLUMN_.receiptEmailStatus] = receiptStatus;
    row[YK_PAYMENT_COLUMN_.sellerTelegramStatus] = ykLocalizeNotificationStatus_(
      read(record, 'Статус уведомления Telegram')
    );
    row[YK_PAYMENT_COLUMN_.sellerEmailStatus] = ykLocalizeNotificationStatus_(
      read(record, 'Статус уведомления Email')
    );

    // Do not resend owner notifications for payments already synced before
    // notification tracking was introduced.
    if (providerStatus === 'succeeded' && orderSyncStatus === 'saved') {
      if (!row[YK_PAYMENT_COLUMN_.sellerTelegramStatus]) {
        row[YK_PAYMENT_COLUMN_.sellerTelegramStatus] =
          'Пропущено: платёж обработан до включения уведомлений';
      }
      if (!row[YK_PAYMENT_COLUMN_.sellerEmailStatus]) {
        row[YK_PAYMENT_COLUMN_.sellerEmailStatus] =
          'Пропущено: платёж обработан до включения уведомлений';
      }
    }

    return row;
  });

  // Preserve all technical fields before removing them from the visible sheet.
  metaEntries.forEach(function(entry) {
    ykSetPaymentMeta_(metaSheet, entry.orderId, {
      paidAt: entry.paidAt,
      testMode: entry.testMode,
      cartItems: entry.cartItems,
      lastError: entry.lastError,
      orderSyncStatus: entry.orderSyncStatus
    });
  });

  var output = [YK_PAYMENT_HEADERS_].concat(migratedRows);
  if (sheet.getMaxColumns() < YK_PAYMENT_HEADERS_.length) {
    sheet.insertColumnsAfter(
      sheet.getMaxColumns(),
      YK_PAYMENT_HEADERS_.length - sheet.getMaxColumns()
    );
  }

  // Clear legacy dropdowns and notes before old technical columns are removed.
  sheet.getRange(
    1,
    1,
    Math.max(lastRow, 1),
    Math.max(lastColumn, YK_PAYMENT_HEADERS_.length)
  ).clearDataValidations().clearNote();

  sheet.getRange(1, 1, output.length, YK_PAYMENT_HEADERS_.length).setValues(output);

  // The visible register now contains only its 20 public/business columns.
  var maxColumns = sheet.getMaxColumns();
  if (maxColumns > YK_PAYMENT_HEADERS_.length) {
    sheet.deleteColumns(
      YK_PAYMENT_HEADERS_.length + 1,
      maxColumns - YK_PAYMENT_HEADERS_.length
    );
  }

  ykFormatPaymentsSheet_(sheet);
}

/**
 * Builds a locale-aware formula from the verified YooKassa status only.
 * Manual overrides are not supported.
 */
function ykBuildPaymentStatusFormula_(sheet) {
  var locale = String(sheet.getParent().getSpreadsheetLocale() || 'en_US').toLowerCase();
  var separator = /^(ru|be|uk|nl|de|fr|es|it|pt|pl|cs|sk|da|fi|no|sv|tr|hu|ro|bg|el)/.test(locale)
    ? ';'
    : ',';

  return '=IF(RC[11]=""' + separator +
    '""' + separator +
    'IF(RC[11]="succeeded"' + separator +
      '"оплачен"' + separator +
      'IF(RC[11]="creation_failed"' + separator +
        '"ошибка оплаты"' + separator +
        '"не оплачен")))';
}

function ykSetPaymentStatusFormula_(sheet, rowNumber) {
  sheet.getRange(rowNumber, YK_PAYMENT_COLUMN_.status + 1)
    .setFormulaR1C1(ykBuildPaymentStatusFormula_(sheet));
}

function ykFormatPaymentsSheet_(sheet) {
  sheet.setFrozenRows(1);

  [155, 250, 460, 125, 85, 145, 165, 155, 220, 260].forEach(function(width, index) {
    sheet.setColumnWidth(index + 1, width);
  });
  sheet.setColumnWidth(YK_PAYMENT_COLUMN_.customerEmail + 1, 230);
  sheet.setColumnWidth(YK_PAYMENT_COLUMN_.providerStatus + 1, 190);
  sheet.setColumnWidth(YK_PAYMENT_COLUMN_.receiptEmailStatus + 1, 240);
  sheet.setColumnWidth(YK_PAYMENT_COLUMN_.sellerTelegramStatus + 1, 250);
  sheet.setColumnWidth(YK_PAYMENT_COLUMN_.sellerEmailStatus + 1, 250);

  sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length)
    .setWrap(true)
    .setFontWeight('bold');

  sheet.getRange(1, YK_PAYMENT_COLUMN_.status + 1)
    .setNote(
      'Статус формируется автоматически по подтверждённому статусу YooKassa. ' +
      'Ручное редактирование защищено.'
    );

  var lastRow = sheet.getLastRow();
  if (lastRow < 2) {
    sheet.hideColumns(YK_PAYMENT_COLUMN_.providerStatus + 1);
    ykProtectPaymentSystemColumns_(sheet);
    return;
  }

  sheet.getRange(2, YK_PAYMENT_COLUMN_.createdAt + 1, lastRow - 1, 1)
    .setNumberFormat('dd.MM.yyyy HH:mm:ss');
  sheet.getRange(2, YK_PAYMENT_COLUMN_.amount + 1, lastRow - 1, 1)
    .setNumberFormat('#,##0.00');
  sheet.getRange(2, YK_PAYMENT_COLUMN_.orderComposition + 1, lastRow - 1, 1)
    .setWrap(true);

  var statusFormulas = [];
  for (var row = 2; row <= lastRow; row += 1) {
    statusFormulas.push([ykBuildPaymentStatusFormula_(sheet)]);
  }
  sheet.getRange(
    2,
    YK_PAYMENT_COLUMN_.status + 1,
    lastRow - 1,
    1
  ).setFormulasR1C1(statusFormulas);

  sheet.hideColumns(YK_PAYMENT_COLUMN_.providerStatus + 1);
  ykProtectPaymentSystemColumns_(sheet);

  if (typeof sheet.autoResizeRows === 'function') {
    sheet.autoResizeRows(2, lastRow - 1);
  }
}

/**
 * Protects the visible payment status and its hidden provider source.
 * The spreadsheet owner retains access; other editors cannot overwrite them.
 */
function ykProtectPaymentSystemColumns_(sheet) {
  var maxRows = sheet.getMaxRows();
  if (maxRows < 2) return;

  var currentUserEmail = Session.getEffectiveUser().getEmail();
  var columns = [
    {
      column: YK_PAYMENT_COLUMN_.status + 1,
      description: 'Автоматический статус платежа — только для чтения'
    },
    {
      column: YK_PAYMENT_COLUMN_.providerStatus + 1,
      description: 'Служебный статус YooKassa — только для записи Apps Script'
    }
  ];
  var protections = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE);

  columns.forEach(function(item) {
    var protectedRange = sheet.getRange(2, item.column, maxRows - 1, 1);
    var protection = null;

    for (var i = 0; i < protections.length; i += 1) {
      var range = protections[i].getRange();
      if (range.getColumn() === item.column && range.getNumColumns() === 1) {
        protection = protections[i];
        break;
      }
    }

    if (protection) {
      protection.setRange(protectedRange);
    } else {
      protection = protectedRange.protect();
      protections.push(protection);
    }

    protection.setDescription(item.description);
    protection.setWarningOnly(false);

    if (currentUserEmail) {
      // Google recommends adding the effective user before removing editors;
      // otherwise inherited/group-based access can make removeEditors fail.
      protection.addEditor(currentUserEmail);

      var editorsToRemove = protection.getEditors()
        .map(function(editor) { return editor.getEmail(); })
        .filter(function(email) { return email && email !== currentUserEmail; });

      if (editorsToRemove.length) {
        protection.removeEditors(editorsToRemove);
      }
    }

    if (protection.canDomainEdit()) {
      protection.setDomainEdit(false);
    }
  });
}

/**
 * Run once manually after updating this file to migrate the payment register.
 * It removes the legacy manual-status column and protects both system statuses.
 */
function ykMigratePaymentRegisterAndProtectStatus() {
  var config = ykGetConfig_();
  var sheet = ykGetPaymentsSheet_(config);
  ykFormatPaymentsSheet_(sheet);
  Logger.log(
    'Лист «Оплачен онлайн» обновлён: служебные поля перенесены в скрытый лист, ' +
    'столбцы удалены, статусы уведомлений локализованы, системные статусы защищены.'
  );
}

/**
 * Creates or updates exactly one row in the regular Orders sheet.
 * Existing columns and the hidden request-id column are preserved.
 */
function ykGetConfig_() {
  var properties = PropertiesService.getScriptProperties();
  var configuredPaymentsSheetName = String(
    properties.getProperty('YK_PAYMENTS_SHEET_NAME') || ''
  ).trim();
  var primarySpreadsheetId = String(
    properties.getProperty('SPREADSHEET_ID') || ''
  ).trim();
  var config = {
    enabled: properties.getProperty('YK_PAYMENTS_ENABLED') === 'true',
    mode: properties.getProperty('YK_MODE') || '',
    shopId: properties.getProperty('YK_TEST_SHOP_ID') || '',
    secretKey: properties.getProperty('YK_TEST_SECRET_KEY') || '',
    currency: properties.getProperty('YK_CURRENCY') || '',
    returnUrl: properties.getProperty('YK_RETURN_URL') || '',
    spreadsheetId: properties.getProperty('YK_CATALOG_SPREADSHEET_ID') ||
      primarySpreadsheetId,
    catalogSheetName: properties.getProperty('YK_CATALOG_SHEET_NAME') || CONFIG.CATALOG_SHEET_NAME,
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

  if (!primarySpreadsheetId) {
    throw ykPublicError_('Не настроена рабочая Google Таблица.');
  }

  if (config.spreadsheetId !== primarySpreadsheetId ||
      config.catalogSheetName !== CONFIG.CATALOG_SHEET_NAME) {
    throw ykPublicError_(
      'Для складского учёта каталог YooKassa должен использовать тот же Google Spreadsheet ' +
      'и лист «' + CONFIG.CATALOG_SHEET_NAME + '», что и основной каталог сайта. ' +
      'Проверьте YK_CATALOG_SPREADSHEET_ID и YK_CATALOG_SHEET_NAME.'
    );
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
    visible: headers.indexOf('Показывать на сайте'),
    stock: headers.indexOf('Остаток')
  };

  if (indexes.id < 0 || indexes.name < 0 || indexes.price < 0 ||
      indexes.status < 0 || indexes.visible < 0 || indexes.stock < 0) {
    throw ykPublicError_(
      'В каталоге должны быть столбцы «ID», «Название», «Цена, ' +
      config.currency + '», «Статус», «Показывать на сайте» и «Остаток».'
    );
  }

  var products = {};
  var reservedQuantities = getActiveStockReservedQuantities_();
  values.slice(1).forEach(function(row, index) {
    var visible = String(row[indexes.visible] === null ? '' : row[indexes.visible])
      .trim()
      .toLowerCase();

    if (['нет', 'false', '0', 'no'].indexOf(visible) !== -1) return;

    var id = String(row[indexes.id] || '').trim();
    var name = String(row[indexes.name] || '').trim();
    var rawStatus = String(row[indexes.status] || '').trim();
    var rawPrice = row[indexes.price];
    var price = typeof rawPrice === 'number'
      ? rawPrice
      : Number(String(rawPrice).trim().replace(',', '.'));
    var stock = Number(row[indexes.stock]);

    if (!id && !name) return;

    if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(id) || !name ||
        !Number.isFinite(price) || price <= 0 ||
        ['В наличии', 'Под заказ', 'Нет в наличии'].indexOf(rawStatus) === -1 ||
        !Number.isInteger(stock) || stock < 0) {
      console.warn('YooKassa catalog row skipped:', index + 2);
      return;
    }

    if (Object.prototype.hasOwnProperty.call(products, id)) {
      throw ykPublicError_('В каталоге повторяется ID товара. Проверьте таблицу.');
    }

    var available = Math.max(0, stock - (reservedQuantities[id] || 0));
    var status = rawStatus === 'Нет в наличии'
      ? 'Нет в наличии'
      : available > 0
        ? 'В наличии'
        : 'Под заказ';

    products[id] = {
      name: name,
      price: price,
      status: status,
      stock: stock,
      available: available
    };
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
  var email = String(request.email || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().toLowerCase();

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
  if (email.length > 254 ||
      !/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i.test(email)) {
    throw ykPublicError_('Укажите корректный Email для получения подтверждения оплаты.');
  }

  return { name: name, phone: phone, address: address, comment: comment, email: email };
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

function ykCalculateAmount_(cart, catalog, skipStockValidation) {
  var totalCents = 0;
  var items = [];

  cart.forEach(function(item) {
    var product = catalog[item.id];
    if (!product || product.status !== 'В наличии') {
      throw ykPublicError_(
        'Оплатить онлайн можно только товары, которые сейчас есть в наличии. Обновите корзину.'
      );
    }
    if (!skipStockValidation && item.quantity > product.available) {
      throw ykPublicError_(
        'Недостаточно товара «' + product.name + '»: доступно ' +
        product.available + ' шт., в заказе — ' + item.quantity + ' шт.'
      );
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
    sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length).setValues([YK_PAYMENT_HEADERS_]);
    ykGetPaymentMetaSheet_(config);
    ykFormatPaymentsSheet_(sheet);
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, YK_PAYMENT_HEADERS_.length).setValues([YK_PAYMENT_HEADERS_]);
    ykGetPaymentMetaSheet_(config);
    ykFormatPaymentsSheet_(sheet);
    return sheet;
  }

  var existingWidth = sheet.getLastColumn();
  var oldHeaders = sheet.getRange(1, 1, 1, existingWidth)
    .getDisplayValues()[0]
    .map(function(value) {
      var header = String(value || '').trim();
      return YK_PAYMENT_ENGLISH_TO_PREVIOUS_[header] || header;
    });

  var alreadyCurrent = YK_PAYMENT_HEADERS_.every(function(header, index) {
    return oldHeaders[index] === header;
  });

  if (alreadyCurrent) {
    ykGetPaymentMetaSheet_(config);
    ykFormatPaymentsSheet_(sheet);
    return sheet;
  }

  var required = [
    'ID заказа', 'Дата создания', 'ID запроса клиента',
    'Ключ защиты от повторов', 'ID платежа', 'Сумма', 'Валюта',
    'Статус платежа', 'Имя клиента',
    'Телефон клиента', 'Адрес клиента', 'Комментарий клиента'
  ];
  var available = {};
  oldHeaders.forEach(function(header) { if (header) available[header] = true; });
  var missing = required.filter(function(header) { return !available[header]; });

  if (missing.length) {
    throw new Error(
      'Неизвестная структура листа "' + config.paymentsSheetName +
      '". Отсутствуют колонки: ' + missing.join(', ') +
      '. Данные не изменены.'
    );
  }

  ykMigratePaymentSheet_(sheet, oldHeaders, config);
  return sheet;
}
function ykFindPaymentByRequestId_(sheet, requestId, metaSheet) {
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i += 1) {
    var row = values[i];
    if (String(row[YK_PAYMENT_COLUMN_.requestId]) !== requestId) continue;

    var orderId = String(row[YK_PAYMENT_COLUMN_.orderId] || '');
    var meta = ykGetPaymentMeta_(metaSheet, orderId);

    return {
      row: i + 1,
      orderId: orderId,
      idempotenceKey: String(row[YK_PAYMENT_COLUMN_.idempotenceKey]),
      paymentId: String(row[YK_PAYMENT_COLUMN_.paymentId]),
      amount: String(row[YK_PAYMENT_COLUMN_.amount]),
      currency: String(row[YK_PAYMENT_COLUMN_.currency]),
      providerStatus: String(row[YK_PAYMENT_COLUMN_.providerStatus]),
      confirmationUrl: String(row[YK_PAYMENT_COLUMN_.confirmationUrl]),
      cartItems: meta.cartItems,
      testMode: meta.testMode,
      stockManaged: meta.stockManaged,
      paidAt: meta.paidAt,
      statusToken: String(row[YK_PAYMENT_COLUMN_.statusToken]),
      customerName: String(row[YK_PAYMENT_COLUMN_.customerName]),
      customerPhone: String(row[YK_PAYMENT_COLUMN_.customerPhone]),
      customerAddress: String(row[YK_PAYMENT_COLUMN_.customerAddress]),
      customerComment: String(row[YK_PAYMENT_COLUMN_.customerComment]),
      customerEmail: String(row[YK_PAYMENT_COLUMN_.customerEmail] || ''),
      orderComposition: String(row[YK_PAYMENT_COLUMN_.orderComposition] || '')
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
    var apiError = new Error(
      'YooKassa API error: ' +
      (result.description || result.message || ('HTTP ' + statusCode))
    );
    apiError.httpStatus = statusCode;
    throw apiError;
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
