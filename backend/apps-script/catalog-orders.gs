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
    'Показывать на сайте',
    'Остаток'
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
 * Возвращает HTML документа согласия на обработку данных через Яндекс.Метрику и LiveInternet.
 * Текст хранится на стороне Apps Script и выдаётся публичному frontend по отдельному GET action.
 */
function getCookieConsentDocument_() {
  return "<h2 class=\"cookie-consent-modal__title\" id=\"cookieConsentModalTitle\">Согласие на обработку персональных данных с помощью сервисов «Яндекс.Метрика», LiveInternet</h2>\n\n<p>Настоящее Согласие на обработку персональных данных (далее — Согласие) предоставляется для сайта <a href=\"https://www.hookah-e.shop/\" target=\"_blank\" rel=\"noopener noreferrer\">https://www.hookah-e.shop/</a> в соответствии с Федеральным законом от 27 июля 2006 года № 152-ФЗ «О персональных данных» (далее — 152-ФЗ).</p>\n\n<h3>1. Общие положения</h3>\n<p><strong>1.1.</strong> Я (далее — «Пользователь» или «Субъект персональных данных»), осуществляя заполнение и отправку заявки на сайте, подтверждая свою полную дееспособность и, если применимо, законность своего представительства в отношении ограниченно дееспособного или недееспособного лица, даю согласие на обработку персональных данных как без использования средств автоматизации, так и с их использованием, в соответствии с Федеральным законом от 27.07.2006 № 152-ФЗ «О персональных данных», Пользовательским соглашением ИП Скрицкий Константин Эдуардович, Политикой конфиденциальности обработки персональных данных, размещёнными на сайте ИП Скрицкий Константин Эдуардович <a href=\"https://www.hookah-e.shop/\" target=\"_blank\" rel=\"noopener noreferrer\">https://www.hookah-e.shop/</a>. Продолжая использовать сайт <a href=\"https://www.hookah-e.shop/\" target=\"_blank\" rel=\"noopener noreferrer\">https://www.hookah-e.shop/</a>, я даю полное, безоговорочное и однозначное Согласие на обработку персональных данных (далее — Согласие) посредством сервисов веб-аналитики «Яндекс.Метрика» и LiveInternet на следующих условиях: Согласие выдано ИП Скрицкий Константин Эдуардович, ИНН — 420536568783, ОГРНИП — 325420500075082 (далее — Оператор). Перечень персональных данных, на обработку которых Пользователь даёт своё согласие: данные, собираемые метрическими программами.</p>\n\n<p><strong>1.2.</strong> Согласие предоставляется в соответствии с 152-ФЗ, включая изменения, вступающие в силу с 30 мая 2025 года (ФЗ № 420-ФЗ от 30.11.2024), и Политикой конфиденциальности обработки персональных данных, размещённой по адресу: <a href=\"https://www.hookah-e.shop/politika-obrabotki-personalnyx-dannyx.html\" target=\"_blank\" rel=\"noopener noreferrer\">https://www.hookah-e.shop/politika-obrabotki-personalnyx-dannyx.html</a>.</p>\n\n<p><strong>1.3.</strong> Согласие является общедоступным документом и размещено по адресу: <a href=\"https://www.hookah-e.shop/soglasie-na-obrabotky-personalnyx-dannyx.html\" target=\"_blank\" rel=\"noopener noreferrer\">https://www.hookah-e.shop/soglasie-na-obrabotky-personalnyx-dannyx.html</a>.</p>\n\n<h3>2. Категории обрабатываемых данных</h3>\n<p><strong>2.1.</strong> Оператор осуществляет обработку следующих данных:</p>\n<ul>\n<li>Файлы «cookie» (куки-файлы), представляющие собой фрагменты данных, отправленные сервером Оператора и хранимые на устройстве Пользователя. Файлы cookie могут содержать как персональные данные (например, идентификаторы пользователя), так и обезличенные технические данные (например, настройки браузера, данные о действиях на Сайте).</li>\n<li>Пользовательские данные, собираемые через сервисы «Яндекс.Метрика» и LiveInternet, включая: IP-адрес, тип и версию операционной системы, тип и версию браузера, тип устройства и разрешение экрана, источник перехода на Сайт, язык операционной системы (ОС) и браузера, сведения о посещённых страницах, время доступа, адреса запрашиваемых страниц, сведения о действиях на Сайте (нажатия на кнопки, заполнение форм), географическое местоположение (на уровне региона).</li>\n</ul>\n<p><strong>2.2.</strong> Обезличенные данные, собираемые через файлы cookie, используются для анализа пользовательской активности и улучшения работы Сайта.</p>\n\n<h3>3. Цели обработки персональных данных</h3>\n<p><strong>3.1.</strong> Обработка персональных данных осуществляется в следующих целях:</p>\n<ul>\n<li>Анализ пользовательской активности с помощью сервисов «Яндекс.Метрика» и LiveInternet для оценки эффективности Сайта <a href=\"https://www.hookah-e.shop/\" target=\"_blank\" rel=\"noopener noreferrer\">https://www.hookah-e.shop/</a> и улучшения пользовательского опыта;</li>\n<li>Оптимизация функциональности Сайта, включая персонализацию контента;</li>\n<li>Сбор статистических данных о посещаемости и поведении пользователей на Сайте;</li>\n<li>Проведение рекламных кампаний и таргетинга рекламы (с согласия Пользователя);</li>\n<li>Обеспечение корректной работы Сайта и его функций.</li>\n</ul>\n\n<h3>4. Категории субъектов персональных данных</h3>\n<p><strong>4.1.</strong> Обработка данных осуществляется в отношении всех Пользователей Сайта, которые дали согласие на обработку файлов cookie через интерфейс Сайта или настройки браузера.</p>\n\n<h3>5. Способы обработки</h3>\n<p><strong>5.1.</strong> Оператор осуществляет следующие действия с персональными данными: сбор, запись, систематизация, накопление, хранение, уточнение (обновление, изменение), извлечение, использование, обезличивание, передача (доступ, предоставление), блокирование, удаление, уничтожение.</p>\n\n<p><strong>5.2.</strong> Обработка данных осуществляется как с использованием средств автоматизации (сервисы «Яндекс.Метрика» и LiveInternet), так и без их использования (например, анализ логов сервера).</p>\n\n<p><strong>5.3.</strong> Для обработки Оператор передаёт обезличенные данные сервисам «Яндекс.Метрика» и LiveInternet. Персональные данные, если они содержатся в cookie, не передаются третьим лицам без явного согласия Пользователя.</p>\n\n<h3>6. Местонахождение персональных данных</h3>\n<p><strong>6.1.</strong> Персональные данные, собираемые через Сайт <a href=\"https://www.hookah-e.shop/\" target=\"_blank\" rel=\"noopener noreferrer\">https://www.hookah-e.shop/</a>, хранятся на серверах хостинг-провайдера АО «Региональный Сетевой Информационный Центр» (ИНН 7733573894), расположенных на территории Российской Федерации по адресу: 125315, г. Москва, вн. тер. г. муниципальный округ Аэропорт, Ленинградский пр-кт, д. 72, к. 3.</p>\n\n<p><strong>6.2.</strong> Обезличенные данные, обрабатываемые через «Яндекс.Метрику» и LiveInternet, могут храниться на их серверах в Российской Федерации в соответствии с требованиями 152-ФЗ.</p>\n\n<h3>7. Срок обработки и хранения</h3>\n<p><strong>7.1.</strong> Персональные данные обрабатываются и хранятся до получения от Пользователя требования о прекращении обработки или отзыва согласия, но не более 3 (трёх) лет с момента последнего взаимодействия Пользователя с Сайтом, если иное не предусмотрено законодательством.</p>\n\n<p><strong>7.2.</strong> Обезличенные данные, собираемые через «Яндекс.Метрику» и LiveInternet, хранятся в соответствии с их политикой.</p>\n\n<h3>8. Способ отзыва согласия</h3>\n<p><strong>8.1.</strong> Пользователь вправе отозвать согласие на обработку персональных данных, направив письменное уведомление:</p>\n<ul>\n<li>На электронный адрес: <a href=\"mailto:hookah-e@ya.ru\">hookah-e@ya.ru</a>.</li>\n<li>По почтовому адресу: 650024, Кемеровская область, г. Кемерово, ул. Патриотов, 10-4.</li>\n</ul>\n<p><strong>8.2.</strong> Оператор прекращает обработку персональных данных в течение 10 (десяти) рабочих дней с момента получения уведомления, если иное не предусмотрено законодательством.</p>\n\n<h3>9. Настройки файлов cookie</h3>\n<p><strong>9.1.</strong> Пользователь вправе запретить своему устройству приём файлов cookie или ограничить их приём через настройки браузера. При отказе от cookie некоторые функции Сайта могут работать некорректно (например, персонализация контента или аналитика).</p>\n\n<p><strong>9.2.</strong> Пользователь обязуется самостоятельно настроить своё оборудование для обеспечения желаемого уровня защиты данных cookie. Оператор не предоставляет технологических или правовых консультаций по настройке cookie.</p>\n\n<p><strong>9.3.</strong> С 30 мая 2025 года, в соответствии с изменениями 152-ФЗ, использование cookie требует явного согласия Пользователя, полученного через всплывающее окно или чекбокс на Сайте.</p>\n\n<h3>10. Меры по защите персональных данных</h3>\n<p><strong>10.1.</strong> Оператор принимает организационные и технические меры для защиты персональных данных, включая:</p>\n<ul>\n<li>Использование защищённого соединения HTTPS на Сайте;</li>\n<li>Защиту серверов и электронной почты сложными паролями и двухфакторной аутентификацией;</li>\n<li>Регулярное обновление программного обеспечения для защиты от несанкционированного доступа;</li>\n<li>Ограничение доступа к данным третьих лиц и неуполномоченных сотрудников;</li>\n<li>Мониторинг систем на предмет угроз и уязвимостей;</li>\n<li>Соблюдение требований Постановления Правительства РФ № 1119 от 01.11.2012.</li>\n</ul>\n<p><strong>10.2.</strong> В случае утечки персональных данных Оператор уведомляет Роскомнадзор в течение 24 часов и предпринимает меры по минимизации ущерба.</p>\n\n<h3>11. Порядок уничтожения персональных данных</h3>\n<p><strong>11.1.</strong> При достижении цели обработки или при отзыве согласия лицо, ответственное за обработку персональных данных, производит уничтожение данных методом перезаписи (замена всех единиц хранения информации на «0») с составлением акта об уничтожении персональных данных.</p>\n\n<p><strong>11.2.</strong> Уничтожение данных осуществляется в сроки, установленные законодательством (не позднее 7 рабочих дней с момента наступления основания для уничтожения).</p>\n\n<h3>12. Права субъекта персональных данных</h3>\n<p><strong>12.1.</strong> Пользователь имеет права, предусмотренные статьями 14–22 152-ФЗ, включая:</p>\n<ul>\n<li>Право на получение информации о своих персональных данных и порядке их обработки;</li>\n<li>Право на уточнение, блокирование или уничтожение данных, если они неполные, устаревшие, неточные, незаконно полученные или не нужны для заявленной цели;</li>\n<li>Право на отзыв согласия на обработку данных;</li>\n<li>Право на защиту своих прав, включая возмещение убытков и компенсацию морального вреда в судебном порядке;</li>\n<li>Право на обжалование действий Оператора в Роскомнадзор или суд.</li>\n</ul>\n<p><strong>12.2.</strong> Запросы направляются по адресу: <a href=\"mailto:hookah-e@ya.ru\">hookah-e@ya.ru</a> и рассматриваются в течение 10 рабочих дней с возможным продлением до 5 рабочих дней.</p>\n\n<h3>13. Подтверждение согласия</h3>\n<p><strong>13.1.</strong> Пользователь подтверждает своё согласие с настоящим Согласием и Политикой конфиденциальности обработки персональных данных, выполняя следующее действие на Сайте: нажатие на элемент интерфейса с текстом «Мы используем cookie, Яндекс Метрику и LiveInternet, чтобы сайт работал быстрее и лучше» и на кнопку «Соглашаюсь».</p>\n\n<p><strong>13.2.</strong> Указанное действие квалифицируется как простая электронная подпись Пользователя в соответствии с Федеральным законом от 06.04.2011 № 63-ФЗ «Об электронной подписи».</p>\n\n<h3>14. Контактные данные Оператора</h3>\n<p><strong>14.1.</strong> По всем вопросам, связанным с обработкой персональных данных, Пользователи могут обращаться:</p>\n\n<p>Оператор персональных данных: ИП Скрицкий Константин Эдуардович<br>ИНН: 420536568783<br>ОГРНИП: 325420500075082<br>Адрес: 650024, Кемеровская область, г. Кемерово, ул. Патриотов, 10-4</p>\n\n<p>Электронная почта: <a href=\"mailto:hookah-e@ya.ru\">hookah-e@ya.ru</a><br>Телефон: 8 (960) 910 5333</p>\n\n<p class=\"cookie-consent-modal__date\"><strong>Дата размещения:</strong> 15.12.2026 г.<br>Согласие действует до его отзыва.</p>";
}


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
  const params = e && e.parameter ? e.parameter : {};
  const callback = String(params.callback || '').trim();

  try {
    if (typeof ykRouteGet_ === 'function') {
      const paymentResponse = ykRouteGet_(e);
      if (paymentResponse) return paymentResponse;
    }

    let response;
    if (params.action === 'cookie_consent') {
      response = {
        success: true,
        html: getCookieConsentDocument_()
      };
    } else if (params.action === 'stock_check') {
      const productId = String(params.product_id || '').trim();
      const product = getCatalog().find(function(item) {
        return item['ID'] === productId;
      });

      response = product
        ? { success: true, product: {
            id: product['ID'],
            available: product['Доступно'],
            status: product['Статус']
          } }
        : { success: false, message: 'Товар не найден или больше не доступен.' };
    } else {
      response = getCatalog();
    }

    if (callback) {
      if (!isValidJsonpCallback(callback)) {
        return createJsonResponse({ success: false, error: 'Invalid callback' });
      }
      return ContentService
        .createTextOutput(callback + '(' + JSON.stringify(response) + ');')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }

    return createJsonResponse(response);
  } catch (error) {
    console.error('GET error:', error);
    const response = {
      success: false,
      error: params.action === 'cookie_consent'
        ? 'Не удалось получить текст согласия.'
        : 'Не удалось получить данные о наличии.'
    };

    if (callback && isValidJsonpCallback(callback)) {
      return ContentService
        .createTextOutput(callback + '(' + JSON.stringify(response) + ');')
        .setMimeType(ContentService.MimeType.JAVASCRIPT);
    }
    return createJsonResponse(response);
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
      formatRubles_(item.total) +
      ' [' + (item.availabilityStatus || 'Под заказ') + ']'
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
  const reservedQuantities = getActiveStockReservedQuantities_();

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

    const rawStatus = String(row[indexes['Статус']] || '').trim();
    if (['В наличии', 'Под заказ', 'Нет в наличии'].indexOf(rawStatus) === -1) {
      console.warn('Пропущен товар с некорректным статусом: ' + (i + 1));
      continue;
    }
    const available = Math.max(0, Number(row[indexes['Остаток']]) - (reservedQuantities[id] || 0));
    const status = rawStatus === 'Нет в наличии'
      ? 'Нет в наличии'
      : available > 0
        ? 'В наличии'
        : 'Под заказ';

    const product = {
      'ID': id,
      'Название': String(row[indexes['Название']] || '').trim(),
      'Описание': String(row[indexes['Описание']] || '').trim(),
      'Цена, RUB': parsePrice(row[indexes['Цена, RUB']]),
      'Статус': status,
      'Доступно': available,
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
  if (!Number.isInteger(product['Доступно']) || product['Доступно'] < 0) return false;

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

    if (!product || product['Статус'] !== 'Под заказ') {
      throw createPublicError_(
        'Заявка принимается только на товары со статусом «Под заказ». ' +
        'Один из товаров уже изменил состояние. Обновите корзину и попробуйте снова.'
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
      total: itemTotal,
      availabilityStatus: 'Под заказ'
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
    orderType: 'Заявка на товары под заказ',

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
 * Складской учёт. Вызывать setupInventoryTracking один раз после обновления Apps Script.
 */
function setupInventoryTracking() {
  const spreadsheet = getSpreadsheet_();
  const catalog = spreadsheet.getSheetByName(CONFIG.CATALOG_SHEET_NAME);
  if (!catalog) throw new Error('Лист «Каталог» не найден.');

  const width = Math.max(catalog.getLastColumn(), 1);
  const headers = catalog.getRange(1, 1, 1, width).getDisplayValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  let stockColumn = headers.indexOf('Остаток') + 1;

  if (!stockColumn) {
    stockColumn = width + 1;
    catalog.getRange(1, stockColumn).setValue('Остаток');
  }

  const lastRow = catalog.getLastRow();
  if (lastRow > 1) {
    const range = catalog.getRange(2, stockColumn, lastRow - 1, 1);
    range.setValues(range.getValues().map(function(row) {
      return [row[0] === '' || row[0] === null ? 0 : row[0]];
    }));
    range.setNumberFormat('0');
  }

  getStockReservationsSheet_(spreadsheet, true);
  getStockMovementsSheet_(spreadsheet, true);
  SpreadsheetApp.flush();
  return 'Склад подготовлен. Заполните реальные значения в колонке «Остаток».';
}

/**
 * Public entry point for preparing all inventory sheets from the Apps Script editor.
 * Safe to run again: existing stock values and existing sheets are preserved.
 */
function setupStockInfrastructure() {
  return setupInventoryTracking();
}


function getInventorySnapshot_() {
  const spreadsheet = getSpreadsheet_();
  const sheet = spreadsheet.getSheetByName(CONFIG.CATALOG_SHEET_NAME);
  if (!sheet) throw new Error('Лист «Каталог» не найден.');

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return {};
  const headers = values[0].map(function(value) { return String(value || '').trim(); });
  const indexes = {
    id: headers.indexOf('ID'),
    name: headers.indexOf('Название'),
    status: headers.indexOf('Статус'),
    stock: headers.indexOf('Остаток')
  };

  if (indexes.id < 0 || indexes.name < 0 || indexes.status < 0 || indexes.stock < 0) {
    throw new Error('В каталоге отсутствует колонка «Остаток». Запустите setupInventoryTracking().');
  }

  const reserved = getActiveStockReservedQuantities_();
  const inventory = {};
  values.slice(1).forEach(function(row, index) {
    const id = String(row[indexes.id] || '').trim();
    if (!id) return;
    const stock = Number(row[indexes.stock]);
    if (!Number.isInteger(stock) || stock < 0) {
      throw new Error('Некорректный остаток товара «' +
        String(row[indexes.name] || id) + '». Укажите целое число не меньше нуля.');
    }
    const available = Math.max(0, stock - (reserved[id] || 0));
    const rawStatus = String(row[indexes.status] || '').trim();
    if (['В наличии', 'Под заказ', 'Нет в наличии'].indexOf(rawStatus) === -1) {
      throw new Error('Некорректный статус товара «' +
        String(row[indexes.name] || id) + '».');
    }
    const status = rawStatus === 'Нет в наличии'
      ? 'Нет в наличии'
      : available > 0
        ? 'В наличии'
        : 'Под заказ';

    inventory[id] = {
      id: id,
      name: String(row[indexes.name] || '').trim(),
      status: status,
      stock: stock,
      available: available,
      rowNumber: index + 2,
      stockColumn: indexes.stock + 1
    };
  });
  return inventory;
}


function getActiveStockReservedQuantities_() {
  const sheet = getSpreadsheet_().getSheetByName('Резервы склада');
  const reserved = {};
  if (!sheet || sheet.getLastRow() < 2) return reserved;

  const values = sheet.getDataRange().getValues();
  const headers = values[0].map(function(value) { return String(value || '').trim(); });
  const idColumn = headers.indexOf('ID товара');
  const quantityColumn = headers.indexOf('Количество');
  const statusColumn = headers.indexOf('Статус');
  if (idColumn < 0 || quantityColumn < 0 || statusColumn < 0) {
    throw new Error('Структура листа «Резервы склада» повреждена.');
  }

  values.slice(1).forEach(function(row) {
    if (String(row[statusColumn] || '') !== 'Активен') return;
    const id = String(row[idColumn] || '').trim();
    const quantity = Number(row[quantityColumn]);
    if (id && Number.isInteger(quantity) && quantity > 0) {
      reserved[id] = (reserved[id] || 0) + quantity;
    }
  });
  return reserved;
}


function getStockReservationsSheet_(spreadsheet, createIfMissing) {
  const headers = ['ID заказа', 'ID запроса', 'ID товара', 'Количество', 'Статус', 'Создан', 'Истекает'];
  let sheet = spreadsheet.getSheetByName('Резервы склада');

  if (!sheet && createIfMissing) {
    sheet = spreadsheet.insertSheet('Резервы склада');
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    sheet.hideSheet();
  }
  if (sheet) {
    const actual = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    if (!headers.every(function(value, index) { return actual[index] === value; })) {
      throw new Error('Структура листа «Резервы склада» не распознана.');
    }
  }
  return sheet;
}


function getStockMovementsSheet_(spreadsheet, createIfMissing) {
  const headers = ['ID операции', 'ID заказа', 'Тип заказа', 'ID товара', 'Количество',
    'Остаток до', 'Остаток после', 'Статус', 'Дата'];
  let sheet = spreadsheet.getSheetByName('Движение склада');

  if (!sheet && createIfMissing) {
    sheet = spreadsheet.insertSheet('Движение склада');
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
    sheet.hideSheet();
  }
  if (sheet) {
    const actual = sheet.getRange(1, 1, 1, headers.length).getDisplayValues()[0]
      .map(function(value) { return String(value || '').trim(); });
    if (!headers.every(function(value, index) { return actual[index] === value; })) {
      throw new Error('Структура листа «Движение склада» не распознана.');
    }
  }
  return sheet;
}


function assertStockAvailable_(items) {
  const inventory = getInventorySnapshot_();
  items.forEach(function(item) {
    const product = inventory[item.id];
    if (!product || product.status !== 'В наличии') {
      throw createPublicError_('Товар больше не доступен для онлайн-оплаты. Обновите корзину.');
    }
    if (item.quantity > product.available) {
      throw createPublicError_(
        'Недостаточно товара «' + product.name + '»: доступно ' +
        product.available + ' шт., в заказе — ' + item.quantity + ' шт.'
      );
    }
  });
  return inventory;
}


function assertBackorderItems_(items) {
  const inventory = getInventorySnapshot_();
  items.forEach(function(item) {
    const product = inventory[item.id];
    if (!product || product.status === 'Нет в наличии') {
      throw createPublicError_('Товар «' + (product ? product.name : item.id) +
        '» больше не доступен для заказа.');
    }
    if (product.status !== 'Под заказ' || product.available > 0) {
      throw createPublicError_(
        'Товар «' + product.name +
        '» теперь есть в наличии. Обновите корзину и выберите онлайн-оплату.'
      );
    }
  });
  return inventory;
}


function reserveStockForPayment_(orderId, requestId, items) {
  const spreadsheet = getSpreadsheet_();
  const sheet = getStockReservationsSheet_(spreadsheet, true);
  const rows = sheet.getDataRange().getValues().slice(1);
  const existing = rows.filter(function(row) { return String(row[0] || '') === orderId; });

  if (existing.length) {
    const stored = existing.map(function(row) {
      return { id: String(row[2] || ''), quantity: Number(row[3]) };
    }).sort(function(a, b) { return a.id.localeCompare(b.id); });
    const requested = items.map(function(item) {
      return { id: item.id, quantity: item.quantity };
    }).sort(function(a, b) { return a.id.localeCompare(b.id); });

    if (JSON.stringify(stored) !== JSON.stringify(requested)) {
      throw createPublicError_('Состав резерва не совпадает с текущим заказом.');
    }
    if (existing.some(function(row) { return String(row[4] || '') === 'Освобождён'; })) {
      throw createPublicError_('Резерв этого заказа уже освобождён. Создайте новый заказ.');
    }
    return;
  }

  assertStockAvailable_(items);
  const createdAt = new Date();
  const newRows = items.map(function(item) {
    return [orderId, requestId, item.id, item.quantity, 'Активен', createdAt, ''];
  });
  sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, newRows[0].length).setValues(newRows);
  SpreadsheetApp.flush();
}


function setStockReservationExpiry_(orderId, expiresAt) {
  const expiry = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (!orderId || !Number.isFinite(expiry.getTime())) return false;

  const sheet = getStockReservationsSheet_(getSpreadsheet_(), false);
  if (!sheet || sheet.getLastRow() < 2) return false;

  const values = sheet.getDataRange().getValues();
  let updated = false;

  for (let i = 1; i < values.length; i += 1) {
    if (String(values[i][0] || '') !== orderId ||
        String(values[i][4] || '') !== 'Активен') continue;

    sheet.getRange(i + 1, 7).setValue(expiry);
    updated = true;
  }

  if (updated) SpreadsheetApp.flush();
  return updated;
}


function updateStockReservationStatus_(orderId, status) {
  const lock = LockService.getScriptLock();
  const acquiredLock = !lock.hasLock();

  if (acquiredLock) lock.waitLock(15000);

  try {
    const sheet = getStockReservationsSheet_(getSpreadsheet_(), false);
    if (!sheet || sheet.getLastRow() < 2) return;
    const values = sheet.getDataRange().getValues();

    for (let i = 1; i < values.length; i += 1) {
      if (String(values[i][0] || '') !== orderId) continue;
      const currentStatus = String(values[i][4] || '');
      if (currentStatus === 'Активен' || currentStatus === status) {
        sheet.getRange(i + 1, 5).setValue(status);
      }
    }
    SpreadsheetApp.flush();
  } finally {
    if (acquiredLock) lock.releaseLock();
  }
}


function applyStockMovement_(orderId, orderType, item) {
  const spreadsheet = getSpreadsheet_();
  const movements = getStockMovementsSheet_(spreadsheet, true);
  const operationId = orderType + ':' + orderId + ':' + item.id;
  const lastRow = movements.getLastRow();
  let movementRow = 0;

  if (lastRow >= 2) {
    const match = movements.getRange(2, 1, lastRow - 1, 1)
      .createTextFinder(operationId).matchCase(true).matchEntireCell(true).findNext();
    if (match) movementRow = match.getRow();
  }

  let product = getInventorySnapshot_()[item.id];
  if (!product) throw createPublicError_('Товар «' + item.id + '» отсутствует в каталоге.');

  if (!movementRow) {
    if (product.stock < item.quantity) {
      throw createPublicError_('Недостаточно физического остатка товара «' + product.name + '».');
    }
    movements.appendRow([
      operationId, orderId, orderType, item.id, item.quantity,
      product.stock, product.stock - item.quantity, 'Ожидает применения', new Date()
    ]);
    SpreadsheetApp.flush();
    movementRow = movements.getLastRow();
  }

  const movement = movements.getRange(movementRow, 1, 1, 9).getValues()[0];
  const beforeStock = Number(movement[5]);
  const afterStock = Number(movement[6]);
  if (Number(movement[4]) !== item.quantity) {
    throw new Error('Количество в журнале складских операций не совпадает с заказом.');
  }
  if (String(movement[7] || '') === 'Применено') return;

  product = getInventorySnapshot_()[item.id];
  if (product.stock === afterStock) {
    movements.getRange(movementRow, 8).setValue('Применено');
    SpreadsheetApp.flush();
    return;
  }
  if (product.stock !== beforeStock) {
    throw new Error('Остаток товара «' + product.name +
      '» изменился во время незавершённой операции. Требуется сверка склада.');
  }

  spreadsheet.getSheetByName(CONFIG.CATALOG_SHEET_NAME)
    .getRange(product.rowNumber, product.stockColumn).setValue(afterStock);
  SpreadsheetApp.flush();
  movements.getRange(movementRow, 8).setValue('Применено');
  SpreadsheetApp.flush();
}


function commitStockForOrder_(orderId, orderType, items) {
  items.forEach(function(item) { applyStockMovement_(orderId, orderType, item); });
  if (orderType === 'payment') updateStockReservationStatus_(orderId, 'Списан');
}


function parseStockComposition_(value) {
  let items;
  try { items = JSON.parse(String(value || '')); }
  catch (error) { throw new Error('Не удалось прочитать состав складской операции из заявки.'); }

  if (!Array.isArray(items) || !items.length) {
    throw new Error('В заявке отсутствует состав складской операции.');
  }
  return items.map(function(item) {
    const id = String(item && item.id || '').trim();
    const quantity = Number(item && item.quantity);
    if (!isValidProductId_(id) || !Number.isInteger(quantity) || quantity < 1) {
      throw new Error('Состав складской операции в заявке повреждён.');
    }
    return { id: id, quantity: quantity };
  });
}


function ensureOrderStockColumns_(sheet) {
  const required = [CONFIG.ORDER_REQUEST_ID_HEADER, 'Состав склада', 'Статус списания склада'];
  let width = Math.max(sheet.getLastColumn(), CONFIG.ORDER_HEADERS.length);
  const headers = sheet.getRange(1, 1, 1, width).getDisplayValues()[0]
    .map(function(value) { return String(value || '').trim(); });
  const indexes = {};

  required.forEach(function(header) {
    let index = headers.indexOf(header);
    if (index < 0) {
      width += 1;
      sheet.getRange(1, width).setValue(header);
      headers.push(header);
      index = width - 1;
    }
    indexes[header] = index + 1;
    try { sheet.hideColumns(index + 1); } catch (error) {}
  });
  return indexes;
}


function findOrderRowByRequestId_(sheet, requestIdColumn, requestId) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return 0;
  const match = sheet.getRange(2, requestIdColumn, lastRow - 1, 1)
    .createTextFinder(requestId).matchCase(true).matchEntireCell(true).findNext();
  return match ? match.getRow() : 0;
}


function completeSavedOrderStockMovement_(sheet, rowNumber) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn())
    .getDisplayValues()[0].map(function(value) { return String(value || '').trim(); });
  const compositionColumn = headers.indexOf('Состав склада') + 1;
  const statusColumn = headers.indexOf('Статус списания склада') + 1;
  if (!compositionColumn || !statusColumn) return;

  const composition = String(sheet.getRange(rowNumber, compositionColumn).getValue() || '');
  const status = String(sheet.getRange(rowNumber, statusColumn).getValue() || '');
  if (!composition || status === 'Списано') return;

  const orderId = String(sheet.getRange(rowNumber, 2).getValue() || '').trim();
  commitStockForOrder_(orderId, 'request', parseStockComposition_(composition));
  sheet.getRange(rowNumber, statusColumn).setValue('Списано');
  SpreadsheetApp.flush();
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

    const internalColumns = ensureOrderStockColumns_(sheet);
    const requestIdColumn = internalColumns[CONFIG.ORDER_REQUEST_ID_HEADER];
    const compositionColumn = internalColumns['Состав склада'];
    const stockStatusColumn = internalColumns['Статус списания склада'];

    const existingOrderRow = findOrderRowByRequestId_(sheet, requestIdColumn, requestId);
    if (existingOrderRow) {
      const existingOrderId = String(sheet.getRange(existingOrderRow, 2).getValue() || '').trim();
      const stockStatus = String(sheet.getRange(existingOrderRow, stockStatusColumn).getValue() || '');
      const stockComposition = String(sheet.getRange(existingOrderRow, compositionColumn).getValue() || '');

      if (stockComposition && stockStatus !== 'Списано') {
        completeSavedOrderStockMovement_(sheet, existingOrderRow);
        return { duplicate: false, recovered: true, orderId: existingOrderId };
      }

      return { duplicate: true, orderId: existingOrderId };
    }

    assertBackorderItems_(order.items);
    enforceOrderRateLimit_(order.phone);

    const itemsText = order.items
      .map(function(item) {
        return (
          item.name +
          ' × ' +
          item.quantity +
          ' = ' +
          formatRubles_(item.total) +
          ' [' + (item.availabilityStatus || 'Под заказ') + ']'
        );
      })
      .join('\n');

    const quantities = order.items
      .map(function(item) {
        return item.quantity;
      })
      .join(', ');

    const row = new Array(Math.max(requestIdColumn, compositionColumn, stockStatusColumn)).fill('');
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
    // Заявка содержит только товары «Под заказ»: складской состав пустой.
    // Это не создаёт фиктивное списание или резерв.
    row[compositionColumn - 1] = '';
    row[stockStatusColumn - 1] = 'Не требуется: под заказ';

    sheet.appendRow(row);

    const savedRow = sheet.getLastRow();
    sheet.getRange(savedRow, 5).setNumberFormat('#,##0.00 "₽"');
    SpreadsheetApp.flush();

    // Товары «Под заказ» не участвуют в движении физического склада.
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
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const spreadsheet = getSpreadsheet_();
    const sheet = getOrdersSheet_(spreadsheet);
    if (!sheet || sheet.getLastRow() < 2) return '';

    const headerWidth = Math.max(sheet.getLastColumn(), CONFIG.ORDER_HEADERS.length);
    const headers = sheet.getRange(1, 1, 1, headerWidth)
      .getDisplayValues()[0].map(function(value) { return String(value).trim(); });
    const requestIdColumn = headers.indexOf(CONFIG.ORDER_REQUEST_ID_HEADER) + 1;
    if (requestIdColumn === 0) return '';

    const rowNumber = findOrderRowByRequestId_(sheet, requestIdColumn, requestId);
    if (!rowNumber) return '';

    completeSavedOrderStockMovement_(sheet, rowNumber);
    return String(sheet.getRange(rowNumber, 2).getDisplayValue() || '').trim();
  } finally {
    lock.releaseLock();
  }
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



/**
 * Подготавливает колонку складских остатков на листе "Каталог".
 *
 * - Создаёт колонку "Остаток", если её ещё нет.
 * - Для существующих товаров заполняет только пустые ячейки нулём.
 * - Не перезаписывает уже указанные остатки.
 *
 * ВАЖНО: после запуска замените нули фактическими остатками.
 * Ноль означает, что товара физически нет в наличии.
 */
function setupCatalogStockColumn() {
  const spreadsheet = getSpreadsheet_();
  const sheet = spreadsheet.getSheetByName(CONFIG.CATALOG_SHEET_NAME);

  if (!sheet) {
    throw new Error(
      'Лист "' + CONFIG.CATALOG_SHEET_NAME + '" не найден.'
    );
  }

  const lastColumn = sheet.getLastColumn();
  const lastRow = sheet.getLastRow();

  if (lastColumn < 1 || lastRow < 1) {
    throw new Error('Лист каталога пуст или не содержит строки заголовков.');
  }

  const headers = sheet
    .getRange(1, 1, 1, lastColumn)
    .getDisplayValues()[0]
    .map(function(header) {
      return String(header || '').trim();
    });

  const idColumn = headers.indexOf('ID') + 1;

  if (!idColumn) {
    throw new Error('В листе каталога отсутствует обязательная колонка "ID".');
  }

  let stockColumn = headers.indexOf('Остаток') + 1;
  let columnCreated = false;

  if (!stockColumn) {
    stockColumn = lastColumn + 1;
    sheet.getRange(1, stockColumn).setValue('Остаток');
    columnCreated = true;
  }

  let initializedCount = 0;

  if (lastRow > 1) {
    const rowCount = lastRow - 1;
    const ids = sheet.getRange(2, idColumn, rowCount, 1).getDisplayValues();
    const stockRange = sheet.getRange(2, stockColumn, rowCount, 1);
    const stockValues = stockRange.getValues();

    for (let i = 0; i < rowCount; i += 1) {
      const productId = String(ids[i][0] || '').trim();
      const stockValue = stockValues[i][0];

      if (!productId) continue;

      if (stockValue === '' || stockValue === null) {
        stockValues[i][0] = 0;
        initializedCount += 1;
      }
    }

    if (initializedCount > 0) {
      stockRange.setValues(stockValues);
    }
  }

  SpreadsheetApp.flush();

  const result = {
    sheet: CONFIG.CATALOG_SHEET_NAME,
    stockColumn: 'Остаток',
    columnCreated: columnCreated,
    initializedProducts: initializedCount,
    message: 'Колонка складских остатков подготовлена. Заполните фактическое количество товаров.'
  };

  console.log(JSON.stringify(result));
  return result;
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
