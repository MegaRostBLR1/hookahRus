const CONFIG = {
  // Названия листов.
  CATALOG_SHEET_NAME: 'Каталог',
  ORDERS_SHEET_NAME: 'Заявка',

  // Максимальное количество одного товара.
  MAX_QUANTITY: 99,

  // Максимальное количество товаров во всём заказе.
  MAX_TOTAL_QUANTITY: 99,

  // Ограничения публичного API.
  MAX_REQUEST_BODY_LENGTH: 16000,
  ORDER_RATE_LIMIT_MAX: 5,
  ORDER_RATE_LIMIT_WINDOW_SECONDS: 600,
  ORDER_REQUEST_ID_HEADER: 'ID запроса',
  TURNSTILE_VERIFY_URL: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  TURNSTILE_ACTION: 'order_submit',
  TURNSTILE_MAX_TOKEN_LENGTH: 2048,

  // Заголовки листа "Каталог".
  CATALOG_HEADERS: [
    'ID',
    'Название',
    'Описание',
    'Цена, RUB',
    'Статус',
    'Фото товара',
    'Фото товара (мобильное)',
    'Фото комплектации',
    'Фото комплектации (мобильное)',
    'Порядок',
    'Показывать на сайте'
  ],

  // Заголовки листа "Заявка".
  ORDER_HEADERS: [
    'Дата',
    'ID заказа',
    'Товары',
    'Количество',
    'Сумма, RUB',
    'Имя',
    'Телефон',
    'Адрес',
    'Комментарий',
    'Статус заказа'
  ],

  // Максимальный размер одного сообщения Telegram.
  TELEGRAM_MAX_MESSAGE_LENGTH: 4000
};


/**
 * GET
 *
 * Возвращает каталог.
 *
 * Обычный запрос:
 * /exec
 *
 * JSONP:
 * /exec?callback=eHookahCatalog_123
 */
function doGet(e) {
  try {
    if (typeof ykRouteGet_ === 'function') {
      const paymentResponse = ykRouteGet_(e);
      if (paymentResponse) return paymentResponse;
    }

    const catalog = getCatalog();

    const callback =
      e &&
      e.parameter &&
      e.parameter.callback
        ? String(e.parameter.callback).trim()
        : '';

    if (callback) {
      if (!isValidJsonpCallback(callback)) {
        return createJsonResponse({
          success: false,
          error: 'Invalid callback'
        });
      }

      return ContentService
        .createTextOutput(
          callback + '(' + JSON.stringify(catalog) + ');'
        )
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }

    return createJsonResponse(catalog);

  } catch (error) {
    console.error('GET error:', error);

    return createJsonResponse({
      success: false,
      error: 'Не удалось загрузить каталог.'
    });
  }
}


/**
 * POST
 *
 * Принимает заказ с сайта.
 */
function doPost(e) {
  try {
    if (typeof ykRoutePost_ === 'function') {
      const paymentResponse = ykRoutePost_(e);
      if (paymentResponse) return paymentResponse;
    }

    if (!e || !e.postData || !e.postData.contents) {
      return createJsonResponse({
        success: false,
        error: 'Пустой запрос.'
      });
    }

    const requestBody = String(e.postData.contents);

    if (requestBody.length > CONFIG.MAX_REQUEST_BODY_LENGTH) {
      return createJsonResponse({
        success: false,
        error: 'Слишком большой запрос.'
      });
    }

    let payload;

    try {
      payload = JSON.parse(requestBody);
    } catch (error) {
      return createJsonResponse({
        success: false,
        error: 'Некорректный JSON.'
      });
    }

    // Honeypot: обычный посетитель не видит и не заполняет это поле.
    if (normalizeText(payload && payload.website)) {
      return createJsonResponse({
        success: false,
        error: 'Не удалось обработать заявку.'
      });
    }

    const validation = validateOrderPayload(payload);

    if (!validation.valid) {
      return createJsonResponse({
        success: false,
        error: validation.error
      });
    }

    if (isTurnstileEnabled_()) {
      verifyTurnstileToken_(payload.turnstileToken);
    }

    const requestId = validation.requestId || createRequestId_();
    const existingOrderId = getSavedOrderIdByRequestId_(requestId);

    if (existingOrderId) {
      return createJsonResponse({
        success: true,
        orderId: existingOrderId,
        duplicate: true
      });
    }

    const catalog = getCatalog();
    const order = buildOrder(payload, catalog);
    const saveResult = saveOrder(order, requestId);

    // Повтор с тем же requestId возвращает прежний результат,
    // но не создаёт вторую строку и не отправляет уведомления повторно.
    if (saveResult.duplicate) {
      return createJsonResponse({
        success: true,
        orderId: saveResult.orderId,
        duplicate: true
      });
    }

    // Уведомления отправляются только после сохранения заявки.
    notifyOrder(order);

    return createJsonResponse({
      success: true,
      orderId: order.orderId
    });

  } catch (error) {
    console.error('POST error:', error);

    return createJsonResponse({
      success: false,
      error: error && error.isPublic
        ? error.message
        : 'Не удалось обработать заявку. Попробуйте позже.'
    });
  }
}


/**
 * Turnstile is activated explicitly after both client and server keys
 * have been configured. Missing credentials while enabled always fail closed.
 */
function isTurnstileEnabled_() {
  return PropertiesService
    .getScriptProperties()
    .getProperty('TURNSTILE_ENABLED') === 'true';
}


/**
 * Validates a one-time Turnstile token with Cloudflare Siteverify.
 * The secret key is read only from Script Properties.
 */
function verifyTurnstileToken_(token) {
  const responseToken = typeof token === 'string'
    ? token.trim()
    : '';

  if (
    !responseToken ||
    responseToken.length > CONFIG.TURNSTILE_MAX_TOKEN_LENGTH
  ) {
    throw createPublicError_(
      'Подтвердите проверку безопасности и попробуйте снова.'
    );
  }

  const properties = PropertiesService.getScriptProperties();
  const secret = String(
    properties.getProperty('TURNSTILE_SECRET_KEY') || ''
  ).trim();

  const allowedHostnames = String(
    properties.getProperty('TURNSTILE_ALLOWED_HOSTNAMES') || ''
  )
    .split(',')
    .map(function(hostname) {
      return hostname.trim().toLowerCase();
    })
    .filter(Boolean);

  if (!secret || allowedHostnames.length === 0) {
    console.error(
      'Turnstile is enabled, but TURNSTILE_SECRET_KEY or TURNSTILE_ALLOWED_HOSTNAMES is missing.'
    );

    throw createPublicError_(
      'Проверка безопасности временно недоступна. Попробуйте позже.'
    );
  }

  let response;

  try {
    response = UrlFetchApp.fetch(
      CONFIG.TURNSTILE_VERIFY_URL,
      {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({
          secret: secret,
          response: responseToken
        }),
        muteHttpExceptions: true,
        timeoutSeconds: 10
      }
    );
  } catch (error) {
    console.error('Turnstile Siteverify request failed:', error);

    throw createPublicError_(
      'Не удалось проверить безопасность. Попробуйте позже.'
    );
  }

  const statusCode = response.getResponseCode();
  let result;

  try {
    result = JSON.parse(response.getContentText());
  } catch (error) {
    console.error('Turnstile returned an invalid response. HTTP ' + statusCode);

    throw createPublicError_(
      'Проверка безопасности временно недоступна. Попробуйте позже.'
    );
  }

  if (statusCode < 200 || statusCode >= 300 || !result || result.success !== true) {
    const errorCodes = result && Array.isArray(result['error-codes'])
      ? result['error-codes'].join(', ')
      : 'unknown';

    console.warn('Turnstile token rejected:', errorCodes);

    throw createPublicError_(
      'Проверка безопасности не пройдена. Пройдите её ещё раз.'
    );
  }

  const hostname = String(result.hostname || '').trim().toLowerCase();

  if (!allowedHostnames.includes(hostname)) {
    console.warn('Turnstile hostname mismatch:', hostname || 'missing');

    throw createPublicError_(
      'Проверка безопасности не пройдена. Обновите страницу и попробуйте снова.'
    );
  }

  if (result.action !== CONFIG.TURNSTILE_ACTION) {
    console.warn('Turnstile action mismatch:', result.action || 'missing');

    throw createPublicError_(
      'Проверка безопасности не пройдена. Обновите страницу и попробуйте снова.'
    );
  }

  return true;
}


/**
 * Creates an error safe to return to the public form.
 */
function createPublicError_(message) {
  const error = new Error(message);
  error.isPublic = true;
  return error;
}


/**
 * Получает настройки уведомлений
 * из Script Properties.
 *
 * НИКОГДА не храним Telegram token
 * непосредственно в исходном коде.
 */
function getNotificationConfig() {
  const properties =
    PropertiesService.getScriptProperties();

  return {
    botToken: String(
      properties.getProperty('TELEGRAM_BOT_TOKEN') || ''
    ).trim(),

    chatId: String(
      properties.getProperty('TELEGRAM_CHAT_ID') || ''
    ).trim(),

    email: String(
      properties.getProperty('NOTIFICATION_EMAIL') || ''
    ).trim()
  };
}


/**
 * Отправляет уведомления о заказе.
 *
 * Telegram и email обрабатываются независимо.
 */
function notifyOrder(order) {
  try {
    sendTelegramNotification(order);
  } catch (error) {
    console.error(
      'Telegram notification error:',
      error
    );
  }

  try {
    sendEmailNotification(order);
  } catch (error) {
    console.error(
      'Email notification error:',
      error
    );
  }
}


/**
 * Отправляет заказ в Telegram.
 */
function sendTelegramNotification(order) {
  const config = getNotificationConfig();

  if (!config.botToken) {
    throw new Error(
      'Не задано свойство TELEGRAM_BOT_TOKEN.'
    );
  }

  if (!config.chatId) {
    throw new Error(
      'Не задано свойство TELEGRAM_CHAT_ID.'
    );
  }

  const message =
    buildOrderNotificationMessage(order);

  const chunks = splitTelegramMessage(
    message,
    CONFIG.TELEGRAM_MAX_MESSAGE_LENGTH
  );

  chunks.forEach(function(chunk) {
    const response = UrlFetchApp.fetch(
      'https://api.telegram.org/bot' +
      config.botToken +
      '/sendMessage',
      {
        method: 'post',

        contentType: 'application/json',

        payload: JSON.stringify({
          chat_id: config.chatId,
          text: chunk
        }),

        muteHttpExceptions: true
      }
    );

    const responseCode =
      response.getResponseCode();

    const responseText =
      response.getContentText();

    let responseData;

    try {
      responseData =
        JSON.parse(responseText);
    } catch (error) {
      throw new Error(
        'Telegram вернул некорректный ответ. HTTP ' +
        responseCode
      );
    }

    if (
      responseCode < 200 ||
      responseCode >= 300 ||
      !responseData.ok
    ) {
      throw new Error(
        'Telegram API error: ' +
        responseText
      );
    }
  });
}


/**
 * Формирует текст уведомления.
 */
function buildOrderNotificationMessage(order) {
  const lines = [];

  lines.push(
    'Тип заказа: ' + (order.orderType || 'Заявка')
  );

  lines.push(
    '🛒 Новый заказ ' + order.orderId
  );

  lines.push('');

  lines.push('Товары:');

  order.items.forEach(function(item) {
    lines.push(
      item.name +
      ' × ' +
      item.quantity +
      ' = ' +
      formatRubles_(item.total)
    );
  });

  lines.push('');

  lines.push(
    'Количество: ' +
    order.totalQuantity
  );

  lines.push(
    'Сумма: ' +
    formatRubles_(order.total)
  );

  if (order.paymentMethod) {
    lines.push('Способ оплаты: ' + order.paymentMethod);
  }

  if (order.paymentStatus) {
    lines.push('Статус оплаты: ' + order.paymentStatus);
  }

  lines.push('');

  lines.push(
    'Имя: ' +
    order.name
  );

  lines.push(
    'Телефон: ' +
    order.phone
  );

  lines.push(
    'Адрес: ' +
    order.address
  );

  if (order.comment) {
    lines.push(
      'Комментарий: ' +
      order.comment
    );
  }

  return lines.join('\n');
}


/**
 * Разбивает длинное сообщение Telegram
 * на несколько сообщений.
 */
function splitTelegramMessage(
  message,
  maxLength
) {
  const lines =
    String(message).split('\n');

  const chunks = [];

  let current = '';

  lines.forEach(function(line) {
    const candidate = current
      ? current + '\n' + line
      : line;

    if (candidate.length <= maxLength) {
      current = candidate;
      return;
    }

    if (current) {
      chunks.push(current);
    }

    /*
     * Защита от одной слишком длинной строки.
     */
    if (line.length > maxLength) {
      let remaining = line;

      while (remaining.length > maxLength) {
        chunks.push(
          remaining.substring(0, maxLength)
        );

        remaining =
          remaining.substring(maxLength);
      }

      current = remaining;
    } else {
      current = line;
    }
  });

  if (current) {
    chunks.push(current);
  }

  return chunks;
}


/**
 * Отправляет заказ на email.
 */
function sendEmailNotification(order) {
  const config = getNotificationConfig();

  if (!config.email) {
    throw new Error(
      'Не задано свойство NOTIFICATION_EMAIL.'
    );
  }

  const subject =
    '[' + (order.orderType || 'Заявка') + '] Новый заказ ' + order.orderId;

  const body =
    buildOrderNotificationMessage(order);

  MailApp.sendEmail({
    to: config.email,
    subject: subject,
    body: body
  });
}


/**
 * Загружает каталог из Google Sheets.
 *
 * ID товара хранится в таблице и не зависит от названия.
 * Скрытые товары не передаются на frontend.
 * Сортировка выполняется по колонке "Порядок".
 */
function getCatalog() {
  const spreadsheet = getSpreadsheet_();

  const sheet = spreadsheet.getSheetByName(
    CONFIG.CATALOG_SHEET_NAME
  );

  if (!sheet) {
    throw new Error(
      'Лист "' + CONFIG.CATALOG_SHEET_NAME + '" не найден.'
    );
  }

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map(function(header) {
    return String(header).trim();
  });
  const indexes = getHeaderIndexes(headers);
  const products = [];
  const usedIds = new Set();

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const isEmptyRow = row.every(function(value) {
      return String(value).trim() === '';
    });

    if (isEmptyRow) continue;

    const visible = parseCatalogVisibility_(
      row[indexes['Показывать на сайте']]
    );
    if (!visible) continue;

    const id = String(row[indexes['ID']] || '').trim();
    const rawSortOrder = row[indexes['Порядок']];
    const hasSortOrder = rawSortOrder !== '' && rawSortOrder !== null;
    const sortOrder = hasSortOrder ? Number(rawSortOrder) : i;

    const product = {
      'ID': id,
      'Название': String(row[indexes['Название']] || '').trim(),
      'Описание': String(row[indexes['Описание']] || '').trim(),
      'Цена, RUB': parsePrice(row[indexes['Цена, RUB']]),
      'Статус': String(row[indexes['Статус']] || '').trim(),
      'Фото товара': String(row[indexes['Фото товара']] || '').trim(),
      'Фото товара (мобильное)': String(row[indexes['Фото товара (мобильное)']] || '').trim(),
      'Фото комплектации': String(row[indexes['Фото комплектации']] || '').trim(),
      'Фото комплектации (мобильное)': String(row[indexes['Фото комплектации (мобильное)']] || '').trim(),
      'Порядок': sortOrder,
      'Показывать на сайте': 'Да'
    };

    if (!isValidCatalogProduct(product)) {
      console.warn('Пропущена некорректная строка каталога: ' + (i + 1));
      continue;
    }

    if (usedIds.has(id)) {
      throw new Error(
        'В каталоге повторяется ID товара "' + id + '". Проверьте строку ' + (i + 1) + '.'
      );
    }

    usedIds.add(id);
    products.push({
      product: product,
      sortOrder: sortOrder,
      rowNumber: i + 1
    });
  }

  products.sort(function(a, b) {
    return a.sortOrder - b.sortOrder || a.rowNumber - b.rowNumber;
  });

  return products.map(function(entry) {
    return entry.product;
  });
}


/**
 * Проверяет наличие обязательных колонок.
 * Порядок столбцов в таблице может меняться.
 */
function getHeaderIndexes(headers) {
  const indexes = {};

  CONFIG.CATALOG_HEADERS.forEach(function(header) {
    const index = headers.indexOf(header);

    if (index === -1) {
      throw new Error(
        'В каталоге отсутствует колонка: ' + header
      );
    }

    indexes[header] = index;
  });

  return indexes;
}


/**
 * Проверяет товар каталога.
 * Desktop-изображения обязательны, мобильные — опциональны.
 */
function isValidCatalogProduct(product) {
  if (!isValidProductId_(product['ID'])) return false;
  if (!product['Название']) return false;
  if (!product['Описание']) return false;
  if (!Number.isFinite(product['Цена, RUB'])) return false;
  if (product['Цена, RUB'] < 0) return false;
  if (!['В наличии', 'Нет в наличии', 'Под заказ'].includes(product['Статус'])) return false;
  if (!product['Фото товара']) return false;
  if (!product['Фото комплектации']) return false;
  if (!Number.isFinite(product['Порядок'])) return false;

  return true;
}


/**
 * Допустимый постоянный ID: латиница в нижнем регистре,
 * цифры, дефис и подчёркивание.
 */
function isValidProductId_(value) {
  return /^[a-z0-9][a-z0-9_-]{0,62}$/.test(String(value || '').trim());
}


/**
 * Пустое значение означает "Да", чтобы новая строка
 * не скрывалась из каталога из-за незаполненной ячейки.
 */
function parseCatalogVisibility_(value) {
  const normalized = String(value === null ? '' : value)
    .trim()
    .toLowerCase();

  if (!normalized) return true;
  if (['да', 'true', '1', 'yes'].indexOf(normalized) !== -1) return true;
  if (['нет', 'false', '0', 'no'].indexOf(normalized) !== -1) return false;

  throw new Error(
    'В колонке "Показывать на сайте" допустимы только значения "Да" или "Нет".'
  );
}


/**
 * Преобразует цену в число.
 */
function parsePrice(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? value
      : NaN;
  }

  const normalized = String(value === null || value === undefined ? '' : value)
    .replace(/\s/g, '')
    .replace(',', '.');

  if (!normalized) {
    return NaN;
  }

  const price = Number(normalized);

  return Number.isFinite(price)
    ? price
    : NaN;
}


/**
 * Проверка входящего заказа.
 */
function validateOrderPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      error: 'Некорректный формат заказа.'
    };
  }

  if (!Array.isArray(payload.items)) {
    return {
      valid: false,
      error: 'Некорректный список товаров.'
    };
  }

  if (payload.items.length === 0) {
    return {
      valid: false,
      error: 'Корзина пуста.'
    };
  }

  if (payload.items.length > 50) {
    return {
      valid: false,
      error: 'Слишком много позиций в заказе.'
    };
  }

  const name = normalizeText(payload.name);
  const phone = normalizeText(payload.phone);
  const address = normalizeText(payload.address);
  const comment = normalizeText(payload.comment);
  const requestId = normalizeText(payload.requestId);

  if (requestId && !/^[A-Za-z0-9_-]{16,80}$/.test(requestId)) {
    return {
      valid: false,
      error: 'Некорректный идентификатор запроса.'
    };
  }

  if (!name) {
    return {
      valid: false,
      error: 'Не указано имя.'
    };
  }

  if (name.length < 2 || name.length > 80) {
    return {
      valid: false,
      error: 'Некорректное имя.'
    };
  }

  if (!/^[\p{L}\p{M}][\p{L}\p{M}'’ -]*$/u.test(name)) {
    return {
      valid: false,
      error: 'Некорректное имя.'
    };
  }

  const phoneDigits = phone.replace(/\D/g, '');

  if (
    !/^\+?\d[\d\s().-]*\d$/.test(phone) ||
    phoneDigits.length < 7 ||
    phoneDigits.length > 15
  ) {
    return {
      valid: false,
      error: 'Некорректный телефон.'
    };
  }

  if (!address) {
    return {
      valid: false,
      error: 'Не указан адрес.'
    };
  }

  if (address.length < 5 || address.length > 200) {
    return {
      valid: false,
      error: 'Некорректный адрес.'
    };
  }

  if (comment.length > 500) {
    return {
      valid: false,
      error: 'Комментарий слишком длинный.'
    };
  }

  let totalQuantity = 0;
  const usedProductIds = new Set();

  for (let i = 0; i < payload.items.length; i++) {
    const item = payload.items[i];

    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return {
        valid: false,
        error: 'Некорректная позиция заказа.'
      };
    }

    if (!isValidProductId_(item.id)) {
      return {
        valid: false,
        error: 'У товара отсутствует корректный ID.'
      };
    }

    const productId = String(item.id).trim();

    if (usedProductIds.has(productId)) {
      return {
        valid: false,
        error: 'В заказе повторяется один и тот же товар.'
      };
    }

    usedProductIds.add(productId);

    const quantity = Number(item.quantity);

    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > CONFIG.MAX_QUANTITY
    ) {
      return {
        valid: false,
        error: 'Некорректное количество товара.'
      };
    }

    totalQuantity += quantity;

    if (totalQuantity > CONFIG.MAX_TOTAL_QUANTITY) {
      return {
        valid: false,
        error: 'Превышено максимальное количество товаров в заказе.'
      };
    }
  }

  return {
    valid: true,
    requestId: requestId
  };
}


/**
 * Формирует заказ.
 *
 * Цена берётся только из Google Sheets.
 * Цена из браузера не принимается.
 */
function buildOrder(payload, catalog) {
  const catalogMap = {};

  catalog.forEach(function(product) {
    catalogMap[product['ID']] = product;
  });

  const orderItems = [];

  let total = 0;
  let totalQuantity = 0;

  payload.items.forEach(function(item) {
    const id = String(item.id).trim();
    const quantity = Number(item.quantity);

    const product = catalogMap[id];

    if (!product || !isProductAvailable(product)) {
      throw createPublicError_(
        'Один из товаров больше недоступен. Обновите каталог и попробуйте снова.'
      );
    }

    const price = product['Цена, RUB'];

    const itemTotal = roundMoney(
      price * quantity
    );

    total += itemTotal;
    totalQuantity += quantity;

    orderItems.push({
      id: id,
      name: product['Название'],
      quantity: quantity,
      total: itemTotal
    });
  });

  if (
    totalQuantity >
    CONFIG.MAX_TOTAL_QUANTITY
  ) {
    throw new Error(
      'Превышено максимальное количество товаров в заказе.'
    );
  }

  return {
    orderType: 'Заявка',

    orderId: generateOrderId(),

    createdAt: new Date(),

    items: orderItems,

    totalQuantity: totalQuantity,

    total: roundMoney(total),

    name: normalizeText(payload.name),

    phone: normalizeText(payload.phone),

    address: normalizeText(payload.address),

    comment: normalizeText(payload.comment),

    status: 'Новый'
  };
}


/**
 * Проверяет доступность товара.
 */
function isProductAvailable(product) {
  const status = String(
    product['Статус'] || ''
  )
    .trim()
    .toLowerCase();

  return status === 'в наличии';
}


/**
 * Сохраняет заказ в Google Sheets.
 */
function saveOrder(order, requestId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);

  try {
    const spreadsheet = getSpreadsheet_();
    let sheet = getOrdersSheet_(spreadsheet);

    if (!sheet) {
      sheet = spreadsheet.insertSheet(CONFIG.ORDERS_SHEET_NAME);
      sheet.getRange(1, 1, 1, CONFIG.ORDER_HEADERS.length)
        .setValues([CONFIG.ORDER_HEADERS]);
      sheet.setFrozenRows(1);
    }

    const baseHeaders = sheet
      .getRange(1, 1, 1, CONFIG.ORDER_HEADERS.length)
      .getDisplayValues()[0]
      .map(function(value) {
        return String(value).trim();
      });

    const headersAreValid = CONFIG.ORDER_HEADERS.every(function(header, index) {
      return baseHeaders[index] === header;
    });

    if (!headersAreValid) {
      throw new Error('Структура листа "Заявка" не соответствует ожидаемой.');
    }

    const headerWidth = Math.max(
      sheet.getLastColumn(),
      CONFIG.ORDER_HEADERS.length
    );

    const headers = sheet
      .getRange(1, 1, 1, headerWidth)
      .getDisplayValues()[0]
      .map(function(value) {
        return String(value).trim();
      });

    let requestIdColumn = headers.indexOf(CONFIG.ORDER_REQUEST_ID_HEADER) + 1;

    if (requestIdColumn === 0) {
      requestIdColumn = headerWidth + 1;
      sheet.getRange(1, requestIdColumn)
        .setValue(CONFIG.ORDER_REQUEST_ID_HEADER);

      try {
        sheet.hideColumns(requestIdColumn);
      } catch (error) {
        console.warn('Не удалось скрыть служебную колонку ID запроса.');
      }
    }

    const existingOrderId = findOrderByRequestId_(
      sheet,
      requestIdColumn,
      requestId
    );

    if (existingOrderId) {
      return {
        duplicate: true,
        orderId: existingOrderId
      };
    }

    enforceOrderRateLimit_(order.phone);

    const itemsText = order.items
      .map(function(item) {
        return (
          item.name +
          ' × ' +
          item.quantity +
          ' = ' +
          formatRubles_(item.total)
        );
      })
      .join('\n');

    const quantities = order.items
      .map(function(item) {
        return item.quantity;
      })
      .join(', ');

    const row = new Array(requestIdColumn).fill('');
    const orderValues = [
      order.createdAt,
      order.orderId,
      safeSheetText_(itemsText),
      safeSheetText_(quantities),
      order.total,
      safeSheetText_(order.name),
      safeSheetText_(order.phone),
      safeSheetText_(order.address),
      safeSheetText_(order.comment),
      order.status
    ];

    orderValues.forEach(function(value, index) {
      row[index] = value;
    });

    row[requestIdColumn - 1] = requestId;

    sheet.appendRow(row);

    const savedRow = sheet.getLastRow();
    sheet.getRange(savedRow, 5).setNumberFormat('#,##0.00 "₽"');
    SpreadsheetApp.flush();

    return {
      duplicate: false,
      orderId: order.orderId
    };

  } finally {
    lock.releaseLock();
  }
}


/**
 * Возвращает таблицу из защищённой настройки Script Properties.
 * ID таблицы не хранится в публичном исходном коде репозитория.
 */
function getSpreadsheet_() {
  const spreadsheetId = String(
    PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID') || ''
  ).trim();

  if (!spreadsheetId) {
    throw new Error('Не настроено свойство SPREADSHEET_ID.');
  }

  return SpreadsheetApp.openById(spreadsheetId);
}


/**
 * Returns the current order log. Renames the old "Заказы" tab in place
 * on first use, keeping all existing rows and formatting.
 */
function getOrdersSheet_(spreadsheet) {
  const currentName = CONFIG.ORDERS_SHEET_NAME;
  const legacyName = 'Заказы';
  const currentSheet = spreadsheet.getSheetByName(currentName);
  const legacySheet = spreadsheet.getSheetByName(legacyName);

  if (currentName === legacyName) return currentSheet;

  if (currentSheet && legacySheet && legacySheet.getLastRow() > 1) {
    throw new Error(
      'В таблице одновременно существуют листы "Заявка" и "Заказы" с данными. ' +
      'Объедините их вручную, чтобы не потерять историю.'
    );
  }

  if (currentSheet) return currentSheet;

  if (legacySheet) {
    legacySheet.setName(currentName);
    return legacySheet;
  }

  return null;
}


/**
 * Быстрая проверка уже сохранённого запроса до чтения каталога.
 * Нужна, чтобы повтор после потери HTTP-ответа сработал даже если
 * товар после первой заявки уже скрыли или изменили его статус.
 */
function getSavedOrderIdByRequestId_(requestId) {
  const spreadsheet = getSpreadsheet_();
  const sheet = getOrdersSheet_(spreadsheet);
  if (!sheet || sheet.getLastRow() < 2) return '';

  const headerWidth = Math.max(
    sheet.getLastColumn(),
    CONFIG.ORDER_HEADERS.length
  );
  const headers = sheet
    .getRange(1, 1, 1, headerWidth)
    .getDisplayValues()[0]
    .map(function(value) {
      return String(value).trim();
    });

  const requestIdColumn = headers.indexOf(CONFIG.ORDER_REQUEST_ID_HEADER) + 1;
  if (requestIdColumn === 0) return '';

  return findOrderByRequestId_(sheet, requestIdColumn, requestId);
}


/**
 * Проверяет, не был ли такой requestId уже сохранён.
 */
function findOrderByRequestId_(sheet, requestIdColumn, requestId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return '';

  const match = sheet
    .getRange(2, requestIdColumn, lastRow - 1, 1)
    .createTextFinder(requestId)
    .matchCase(true)
    .matchEntireCell(true)
    .findNext();

  if (!match) return '';

  return String(
    sheet.getRange(match.getRow(), 2).getDisplayValue() || ''
  ).trim();
}


/**
 * Ограничивает число новых заявок с одного номера телефона.
 * Это дополнительный барьер от простого спама, а не замена CAPTCHA.
 */
function enforceOrderRateLimit_(phone) {
  try {
    const phoneDigits = String(phone).replace(/\D/g, '');
    const digest = Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      phoneDigits,
      Utilities.Charset.UTF_8
    );
    const cacheKey = 'order-rate-' +
      Utilities.base64EncodeWebSafe(digest).replace(/=+$/g, '');

    const cache = CacheService.getScriptCache();
    const now = Date.now();
    const cutoff = now - CONFIG.ORDER_RATE_LIMIT_WINDOW_SECONDS * 1000;
    const cached = cache.get(cacheKey);
    let timestamps = [];

    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) timestamps = parsed;
      } catch (error) {
        timestamps = [];
      }
    }

    timestamps = timestamps
      .map(Number)
      .filter(function(timestamp) {
        return Number.isFinite(timestamp) && timestamp > cutoff;
      });

    if (timestamps.length >= CONFIG.ORDER_RATE_LIMIT_MAX) {
      const error = new Error('Слишком много заявок. Попробуйте позже.');
      error.isPublic = true;
      throw error;
    }

    timestamps.push(now);
    cache.put(
      cacheKey,
      JSON.stringify(timestamps),
      CONFIG.ORDER_RATE_LIMIT_WINDOW_SECONDS
    );
  } catch (error) {
    if (error && error.isPublic) throw error;

    // Ошибка временного кеша не должна блокировать сохранение заявки.
    console.warn('Order rate limit cache unavailable; request was allowed.');
  }
}


/**
 * Генерирует requestId, если его не передал старый frontend.
 */
function createRequestId_() {
  return Utilities.getUuid().replace(/-/g, '');
}


/**
 * Не позволяет текстовым значениям из формы интерпретироваться
 * Google Sheets как формулы.
 */
function safeSheetText_(value) {
  const text = String(value === null || value === undefined ? '' : value);

  return /^[\u0000-\u0020]*[=+@\-]/.test(text)
    ? "'" + text
    : text;
}


/**
 * Генерирует ID заказа.
 */
function generateOrderId() {
  const now = new Date();

  const timestamp = Utilities.formatDate(
    now,
    Session.getScriptTimeZone(),
    'yyyyMMdd-HHmmss'
  );

  const uniqueSuffix = Utilities.getUuid()
    .replace(/-/g, '')
    .substring(0, 12)
    .toUpperCase();

  return 'EH-' + timestamp + '-' + uniqueSuffix;
}


/**
 * Нормализует текст.
 */
function normalizeText(value) {
  if (typeof value !== 'string') return '';

  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


/**
 * Форматирует сумму в российских рублях для уведомлений и журнала заказов.
 */
function formatRubles_(value) {
  return Number(value).toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }) + ' ₽';
}


/**
 * Округляет денежное значение до 2 знаков.
 */
function roundMoney(value) {
  return Math.round(
    (Number(value) + Number.EPSILON) * 100
  ) / 100;
}


/**
 * Проверяет JSONP callback.
 *
 * Разрешены только безопасные JavaScript-идентификаторы.
 */
function isValidJsonpCallback(callback) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(
    callback
  );
}


/**
 * Унифицированный JSON response.
 */
function createJsonResponse(data) {
  return ContentService
    .createTextOutput(
      JSON.stringify(data)
    )
    .setMimeType(
      ContentService.MimeType.JSON
    );
}


function testCatalogConnection() {
  const spreadsheet = getSpreadsheet_();
  const products = getCatalog();

  const result = {
    spreadsheetName: spreadsheet.getName(),
    productCount: products.length,
    productIds: products.map(function(product) {
      return product['ID'];
    })
  };

  console.log(JSON.stringify(result));
  return result;
}


function testTelegram() {
  const config = getNotificationConfig();

  if (!config.botToken) {
    throw new Error('Не задан TELEGRAM_BOT_TOKEN');
  }

  if (!config.chatId) {
    throw new Error('Не задан TELEGRAM_CHAT_ID');
  }

  const response = UrlFetchApp.fetch(
    'https://api.telegram.org/bot' +
    config.botToken +
    '/sendMessage',
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        chat_id: config.chatId,
        text: 'Тест E-Hookah: Telegram подключён.'
      }),
      muteHttpExceptions: true
    }
  );

  const responseText = response.getContentText();

  console.log(responseText);

  if (response.getResponseCode() < 200 ||
      response.getResponseCode() >= 300) {
    throw new Error(
      'Telegram API error: ' + responseText
    );
  }
}
