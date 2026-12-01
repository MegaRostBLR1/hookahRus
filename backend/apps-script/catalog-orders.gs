const CONFIG = {
  // ID Google Таблицы.
  SPREADSHEET_ID: '10wd4b2Pira_PwglGBSAM7fmhX-TAM6y5tcaipFyBvvc',

  // Названия листов.
  CATALOG_SHEET_NAME: 'Каталог',
  ORDERS_SHEET_NAME: 'Заказы',

  // Максимальное количество одного товара.
  MAX_QUANTITY: 99,

  // Максимальное количество товаров
  // во всём заказе.
  MAX_TOTAL_QUANTITY: 99,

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

  // Заголовки листа "Заказы".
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

    let payload;

    try {
      payload = JSON.parse(e.postData.contents);
    } catch (error) {
      return createJsonResponse({
        success: false,
        error: 'Некорректный JSON.'
      });
    }

    const validation = validateOrderPayload(payload);

    if (!validation.valid) {
      return createJsonResponse({
        success: false,
        error: validation.error
      });
    }

    const catalog = getCatalog();

    const order = buildOrder(payload, catalog);

    /*
     * Сначала сохраняем заказ.
     *
     * Это важно: если Telegram или email временно
     * недоступны, заказ всё равно останется в таблице.
     */
    saveOrder(order);

    /*
     * Уведомления отправляются ПОСЛЕ сохранения заказа.
     *
     * Ошибка Telegram/email не должна превращать
     * уже сохранённый заказ в failed response.
     */
    notifyOrder(order);

    return createJsonResponse({
      success: true,
      orderId: order.orderId
    });

  } catch (error) {
    console.error('POST error:', error);

    return createJsonResponse({
      success: false,
      error: error.message || 'Не удалось обработать заказ.'
    });
  }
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
    'Новый заказ ' + order.orderId;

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
  const spreadsheet = SpreadsheetApp.openById(
    CONFIG.SPREADSHEET_ID
  );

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
  if (!payload || typeof payload !== 'object') {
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

  if (
    !/^[А-Яа-яЁёA-Za-z\s-]+$/.test(name)
  ) {
    return {
      valid: false,
      error: 'Некорректное имя.'
    };
  }

  if (!phone) {
    return {
      valid: false,
      error: 'Не указан телефон.'
    };
  }

  if (
    !/^[+\d][\d\s()\-]{6,24}$/.test(phone)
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

  if (
    address.length < 5 ||
    address.length > 200
  ) {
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

  for (let i = 0; i < payload.items.length; i++) {
    const item = payload.items[i];

    if (!item || typeof item !== 'object') {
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

    if (
      totalQuantity >
      CONFIG.MAX_TOTAL_QUANTITY
    ) {
      return {
        valid: false,
        error:
          'Превышено максимальное количество товаров в заказе.'
      };
    }
  }

  return {
    valid: true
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

    if (!product) {
      throw new Error(
        'Товар не найден: ' + id
      );
    }

    if (!isProductAvailable(product)) {
      throw new Error(
        'Товар недоступен: ' +
        product['Название']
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
      price: price,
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
function saveOrder(order) {
  const spreadsheet = SpreadsheetApp.openById(
    CONFIG.SPREADSHEET_ID
  );

  let sheet = spreadsheet.getSheetByName(
    CONFIG.ORDERS_SHEET_NAME
  );

  if (!sheet) {
    sheet = spreadsheet.insertSheet(
      CONFIG.ORDERS_SHEET_NAME
    );

    sheet
      .getRange(
        1,
        1,
        1,
        CONFIG.ORDER_HEADERS.length
      )
      .setValues([
        CONFIG.ORDER_HEADERS
      ]);

    sheet.setFrozenRows(1);
  }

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

  sheet.appendRow([
    order.createdAt,
    order.orderId,
    itemsText,
    quantities,
    order.total,
    order.name,
    order.phone,
    order.address,
    order.comment,
    order.status
  ]);

  sheet.getRange(sheet.getLastRow(), 5).setNumberFormat('#,##0.00 "₽"');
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

  const random = Math.floor(
    1000 + Math.random() * 9000
  );

  return (
    'EH-' +
    timestamp +
    '-' +
    random
  );
}


/**
 * Нормализует текст.
 */
function normalizeText(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, ' ');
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
