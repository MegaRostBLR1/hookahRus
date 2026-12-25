(function() {
  'use strict';

  const SCROLL_LOCKS = {
    MOBILE_MENU: 'mobile-menu',
    MOBILE_CART: 'mobile-cart',
    ORDER_MODAL: 'order-modal'
  };

  const activeScrollLocks = new Set();

  function getScrollbarWidth() {
    return window.innerWidth - document.documentElement.clientWidth;
  }

  function updateBodyScrollLock() {
    if (activeScrollLocks.size > 0) {
      const scrollBarWidth = getScrollbarWidth();
      document.body.classList.add('no-scroll');
      document.body.style.paddingRight = scrollBarWidth > 0 ? `${scrollBarWidth}px` : '';
      return;
    }

    document.body.classList.remove('no-scroll');
    document.body.style.paddingRight = '';
  }

  function setBodyScrollLock(source, locked) {
    if (locked) {
      activeScrollLocks.add(source);
    } else {
      activeScrollLocks.delete(source);
    }

    updateBodyScrollLock();
  }

  const CONFIG = {
    CATALOG_ENDPOINT: 'https://script.google.com/macros/s/AKfycbxTLMCJqcl5Aro0ye4oQoS8JnzjZqV8eg4Yu-i_z7BR8Ouy29E2v1Sv69YUi6Bl-cJ9Cw/exec',
    // Public Cloudflare Turnstile sitekey. Keep empty until the widget is created.
    TURNSTILE_SITE_KEY: '0x4AAAAAAGakj1sdSyEN3N3C',
    CART_STORAGE_KEY: 'e-hookah-cart',
    MAX_QUANTITY: 99,
    CATALOG_TIMEOUT_MS: 30000,
    CONSENT_TIMEOUT_MS: 15000,
    ORDER_TIMEOUT_MS: 20000,
    STOCK_TIMEOUT_MS: 30000
  };

  const ORDER_ENDPOINT = CONFIG.CATALOG_ENDPOINT;
  let PRODUCTS = {};
  const stockCheckInProgress = new Set();
  let orderFormInitialized = false;

  initAccordion();
  initMobileMenu();
  initYear();
  initCookieConsent();
  initPersonalDataPolicyModal();
  initYooKassaPaymentReturn();
  loadCatalog();

  function createOrderRequestId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID().replace(/-/g, '');
    }

    return (
      Date.now().toString(36) +
      Math.random().toString(36).slice(2) +
      Math.random().toString(36).slice(2)
    );
  }

  const PENDING_PAYMENT_CART_PREFIX = 'e-hookah-pending-payment:';

  function persistPendingPaymentItems(orderId, items) {
    if (!orderId || !Array.isArray(items) || !items.length) return false;

    try {
      const payload = items.map(function(item) {
        return { id: String(item.id), quantity: Number(item.quantity) };
      });
      window.localStorage.setItem(
        PENDING_PAYMENT_CART_PREFIX + orderId,
        JSON.stringify(payload)
      );
      return true;
    } catch (error) {
      console.error('Не удалось сохранить состав оплачиваемых товаров:', error);
      return false;
    }
  }

  function finalizePaidCartItems(orderId) {
    if (!orderId) return false;

    const storageKey = PENDING_PAYMENT_CART_PREFIX + orderId;

    try {
      const pendingItems = JSON.parse(window.localStorage.getItem(storageKey) || 'null');
      if (!Array.isArray(pendingItems) || !pendingItems.length) return false;

      const storedCart = JSON.parse(
        window.localStorage.getItem(CONFIG.CART_STORAGE_KEY) || '[]'
      );
      if (!Array.isArray(storedCart)) return false;

      pendingItems.forEach(function(paidItem) {
        const cartItem = storedCart.find(function(item) {
          return item && item.id === paidItem.id;
        });
        if (!cartItem) return;

        const remaining = Number(cartItem.quantity) - Number(paidItem.quantity);
        if (remaining > 0) {
          cartItem.quantity = remaining;
        } else {
          const index = storedCart.indexOf(cartItem);
          storedCart.splice(index, 1);
        }
      });

      window.localStorage.setItem(
        CONFIG.CART_STORAGE_KEY,
        JSON.stringify(storedCart)
      );
      window.localStorage.removeItem(storageKey);
      window.dispatchEvent(new Event('e-hookah-cart-updated'));
      return true;
    } catch (error) {
      console.error('Не удалось обновить корзину после подтверждения оплаты:', error);
      return false;
    }
  }

  function clearPendingPaymentItems(orderId) {
    if (!orderId) return;
    try {
      window.localStorage.removeItem(PENDING_PAYMENT_CART_PREFIX + orderId);
    } catch (error) {
      console.error('Не удалось очистить данные незавершённого платежа:', error);
    }
  }

  function getStatusClass(status) {
    if (status === 'В наличии') return 'available';
    if (status === 'Под заказ') return 'backorder';
    return 'none';
  }

  function formatPrice(value) {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: 'RUB'
    }).format(value);
  }

  function normalizeCatalogProducts(catalog) {
    if (!Array.isArray(catalog)) {
      throw new Error('Каталог имеет неверный формат');
    }

    const products = {};
    const usedIds = new Set();
    let skippedItems = 0;

    catalog.forEach((item) => {
      const id = String(item['ID'] || '').trim();
      const name = String(item['Название'] || '').trim();
      const description = String(item['Описание'] || '').trim();
      const price = Number(item['Цена, RUB']);
      const sourceStatus = String(item['Статус'] || '').trim();
      const rawStock = item['Доступно'];
      const stock = rawStock === undefined || rawStock === null || String(rawStock).trim() === ''
        ? null
        : Number(rawStock);
      const status = stock === null
        ? sourceStatus
        : sourceStatus === 'Нет в наличии'
          ? 'Нет в наличии'
          : stock > 0
            ? 'В наличии'
            : 'Под заказ';
      const desktopImage = String(item['Фото товара'] || '').trim();
      const mobileImage = String(item['Фото товара (мобильное)'] || '').trim() || desktopImage;
      const accessoriesDesktop = String(item['Фото комплектации'] || '').trim();
      const accessoriesMobile = String(item['Фото комплектации (мобильное)'] || '').trim() || accessoriesDesktop;

      const isVisible = String(item['Показывать на сайте'] ?? 'Да')
        .trim()
        .toLowerCase();

      if (['нет', 'false', '0', 'no'].includes(isVisible)) {
        return;
      }

      if (
        !/^[a-z0-9][a-z0-9_-]{0,62}$/.test(id) ||
        usedIds.has(id) ||
        !name ||
        !description ||
        !Number.isFinite(price) ||
        price < 0 ||
        (stock !== null && (!Number.isInteger(stock) || stock < 0)) ||
        !status ||
        !desktopImage ||
        !accessoriesDesktop
      ) {
        skippedItems += 1;
        return;
      }

      usedIds.add(id);

      products[id] = {
        id,
        name,
        description,
        price,
        stock,
        status,
        availabilityStatus: status,
        statusClass: getStatusClass(status),
        image: {
          desktop: desktopImage,
          mobile: mobileImage,
          alt: name
        },
        accessories: {
          desktop: accessoriesDesktop,
          mobile: accessoriesMobile,
          alt: 'Комплектация'
        }
      };
    });

    if (skippedItems > 0) {
      console.warn(`Google Apps Script returned ${skippedItems} invalid catalog item(s); they were skipped.`);
    }

    return products;
  }

  function showCatalogMessage(message, canRetry, isLoading = false) {
    const catalog = document.getElementById('productCatalog');
    if (!catalog) return;

    catalog.innerHTML = '<div class="catalog-message" role="status">' +
      '<p' + (isLoading ? ' class="catalog-message__loading"' : '') + '>' + escapeHtml(message) + '</p>' +
      (canRetry ? '<button class="btn btn-primary catalog-retry-btn" type="button">Повторить загрузку</button>' : '') +
      '</div>';

    if (canRetry) {
      const retryButton = catalog.querySelector('.catalog-retry-btn');
      if (retryButton) retryButton.addEventListener('click', loadCatalog, { once: true });
    }
  }

  function loadCatalog() {
    if (!CONFIG.CATALOG_ENDPOINT) {
      showCatalogMessage('Каталог временно недоступен.', false);
      return;
    }

    showCatalogMessage('Загружаем ассортимент', false, true);

    const callbackName = 'eHookahCatalog_' + Date.now();
    const script = document.createElement('script');
    const url = new URL(CONFIG.CATALOG_ENDPOINT);
    let finished = false;
    let timeoutId = null;

    url.searchParams.set('callback', callbackName);

    const cleanup = function() {
      if (finished) return;
      finished = true;
      if (timeoutId) window.clearTimeout(timeoutId);
      delete window[callbackName];
      script.remove();
    };

    const fail = function(message, error) {
      cleanup();
      if (error) {
        console.error(message, error);
      } else {
        console.error(message);
      }
      showCatalogMessage('Не удалось загрузить ассортимент. Попробуйте ещё раз.', true);
    };

    window[callbackName] = function(catalog) {
      if (finished) return;

      try {
        if (catalog && !Array.isArray(catalog) && catalog.success === false) {
          throw new Error(catalog.error || 'Google Apps Script не смог получить каталог');
        }

        const normalizedProducts = normalizeCatalogProducts(catalog);

        if (Object.keys(normalizedProducts).length === 0) {
          throw new Error('Каталог не содержит корректных товаров');
        }

        PRODUCTS = normalizedProducts;
        renderCatalog();
        initOrderForm();
        cleanup();
      } catch (error) {
        fail('Не удалось загрузить каталог из Google Apps Script:', error);
      }
    };

    script.src = url.toString();
    script.onerror = function() {
      fail('Не удалось получить каталог из Google Apps Script.');
    };

    timeoutId = window.setTimeout(function() {
      fail('Превышено время ожидания каталога из Google Apps Script.');
    }, CONFIG.CATALOG_TIMEOUT_MS);

    document.head.appendChild(script);
  }

function requestProductStock(productId) {
    return new Promise((resolve, reject) => {
      const callbackName = 'eHookahStock_' + createOrderRequestId();
      const script = document.createElement('script');
      const url = new URL(CONFIG.CATALOG_ENDPOINT);
      let finished = false;

      const cleanup = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timeoutId);
        delete window[callbackName];
        script.remove();
      };

      const timeoutId = window.setTimeout(() => {
        cleanup();
        reject(new Error('Не удалось проверить наличие товара. Попробуйте ещё раз.'));
      }, CONFIG.STOCK_TIMEOUT_MS);

      url.searchParams.set('action', 'stock_check');
      url.searchParams.set('product_id', productId);
      url.searchParams.set('callback', callbackName);

      window[callbackName] = (result) => {
        if (finished) return;
        cleanup();

        if (!result || !result.success || !result.product ||
            !Number.isInteger(Number(result.product.available)) ||
            Number(result.product.available) < 0) {
          reject(new Error(result && result.message
            ? result.message
            : 'Не удалось проверить наличие товара. Попробуйте ещё раз.'));
          return;
        }

        resolve({
          available: Number(result.product.available),
          status: String(result.product.status || '')
        });
      };

      script.onerror = () => {
        cleanup();
        reject(new Error('Не удалось проверить наличие товара. Попробуйте ещё раз.'));
      };

      script.src = url.toString();
      document.head.appendChild(script);
    });
  }


  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function renderCatalog() {
    const catalog = document.getElementById('productCatalog');
    if (!catalog) return;

    catalog.innerHTML = Object.entries(PRODUCTS).map(([id, product]) => {
      const canOrder = product.status === 'В наличии';
      const buttonLabel = stockCheckInProgress.has(id)
        ? 'Проверяем...'
        : product.status === 'В наличии'
          ? 'В корзину'
          : product.status === 'Под заказ'
            ? 'Под заказ'
            : 'Нет в наличии';

      return `
        <article class="product-wide-card">
          <div class="product-part">
            <picture>
              <source media="(max-width: 1024px)" srcset="${escapeHtml(product.image.mobile)}">
              <img src="${escapeHtml(product.image.desktop)}" loading="lazy" alt="${escapeHtml(product.image.alt)}">
            </picture>
          </div>
          <div class="product-part info-main">
            <div class="info-content">
              <span class="product-status ${escapeHtml(product.statusClass)}">${escapeHtml(product.stock === null ? 'Наличие уточняется' : product.availabilityStatus)}</span>
              <h3>${escapeHtml(product.name)}</h3>
              <p>${escapeHtml(product.description)}</p>
              <div class="product-price-wrapper">
                <span class="price-label">Цена за комплект:</span>
                <span class="product-price">${formatPrice(product.price)}</span>
              </div>
              <button class="btn btn-primary product-order-btn" type="button" data-product-id="${escapeHtml(id)}"${!canOrder || product.stock === null || stockCheckInProgress.has(id) ? ' disabled' : ''}>${buttonLabel}</button>
            </div>
          </div>
          <div class="product-part photo-kit">
            <picture>
              <source media="(max-width: 1024px)" srcset="${escapeHtml(product.accessories.mobile)}">
              <img src="${escapeHtml(product.accessories.desktop)}" loading="lazy" alt="${escapeHtml(product.accessories.alt)}">
            </picture>
          </div>
        </article>
      `;
    }).join('');
  }

  function initAccordion() {
    const accordionItems = document.querySelectorAll('.accordion-item');

    accordionItems.forEach((accordionItem) => {
      const accordionHeader = accordionItem.querySelector('.accordion-header');
      if (!accordionHeader) return;

      accordionHeader.addEventListener('click', function(event) {
        const isAccordionOpen = accordionItem.classList.contains('active');

        accordionItems.forEach((otherItem) => {
          const otherBody = otherItem.querySelector('.accordion-body');
          otherItem.classList.remove('active');
          if (otherBody) otherBody.style.maxHeight = null;

          const otherHeader = otherItem.querySelector('.accordion-header');
          if (otherHeader) otherHeader.setAttribute('aria-expanded', 'false');
        });

        if (!isAccordionOpen) {
          const currentBody = accordionItem.querySelector('.accordion-body');
          if (currentBody) {
            accordionItem.classList.add('active');
            currentBody.style.maxHeight = `${currentBody.scrollHeight}px`;
            accordionHeader.setAttribute('aria-expanded', 'true');
          }
        }
      });
    });

    window.addEventListener('resize', function() {
      const activeAccordionItems = document.querySelectorAll('.accordion-item.active');
      activeAccordionItems.forEach((activeItem) => {
        const activeBody = activeItem.querySelector('.accordion-body');
        if (activeBody) activeBody.style.maxHeight = `${activeBody.scrollHeight}px`;
      });
    });
  }

  function initMobileMenu() {
    const burgerButton = document.getElementById('burgerBtn');
    const mobileMenu = document.getElementById('mobileMenu');
    const mobileMenuLinks = document.querySelectorAll('.nav-list-mobile a');
    const mobileMenuActionButton = mobileMenu ? mobileMenu.querySelector('.btn-primary') : null;
    let lastFocusedElement = null;

    if (!burgerButton || !mobileMenu) return;

    function getFocusableElements() {
      return Array.from(mobileMenu.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ));
    }

    function toggleMobileMenu() {
      const isOpening = !mobileMenu.classList.contains('active');

      if (isOpening) {
        lastFocusedElement = document.activeElement;
        setBodyScrollLock(SCROLL_LOCKS.MOBILE_MENU, true);
        burgerButton.setAttribute('aria-expanded', 'true');
        mobileMenu.setAttribute('aria-hidden', 'false');
        const firstFocusableElement = mobileMenu.querySelector('a, button');
        if (firstFocusableElement) firstFocusableElement.focus();
      } else {
        closeMobileMenu();
        return;
      }

      burgerButton.classList.add('active');
      mobileMenu.classList.add('active');
    }

    function closeMobileMenu() {
      setBodyScrollLock(SCROLL_LOCKS.MOBILE_MENU, false);
      burgerButton.classList.remove('active');
      mobileMenu.classList.remove('active');
      burgerButton.setAttribute('aria-expanded', 'false');
      mobileMenu.setAttribute('aria-hidden', 'true');
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
      } else {
        burgerButton.focus();
      }
      lastFocusedElement = null;
    }

    burgerButton.addEventListener('click', toggleMobileMenu);

    mobileMenuLinks.forEach((menuLink) => {
      menuLink.addEventListener('click', closeMobileMenu);
    });

    if (mobileMenuActionButton) {
      mobileMenuActionButton.addEventListener('click', closeMobileMenu);
    }

    document.addEventListener('keydown', function(event) {
      if (!mobileMenu.classList.contains('active')) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeMobileMenu();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusableElements = getFocusableElements();
      if (!focusableElements.length) return;

      const firstFocusableElement = focusableElements[0];
      const lastFocusableElement = focusableElements[focusableElements.length - 1];

      if (event.shiftKey && document.activeElement === firstFocusableElement) {
        event.preventDefault();
        lastFocusableElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastFocusableElement) {
        event.preventDefault();
        firstFocusableElement.focus();
      }
    });

    mobileMenu.addEventListener('click', function(event) {
      if (event.target === mobileMenu) closeMobileMenu();
    });
  }

  function initOrderForm() {
    const orderCart = document.getElementById('orderCart');
    const orderCartItems = document.getElementById('orderCartItems');
    const orderCartTotal = document.getElementById('orderCartTotal');
    const orderCartClose = document.getElementById('orderCartClose');
    const headerCart = document.getElementById('headerCart');
    const headerCartCount = document.getElementById('headerCartCount');
    const openOrderModal = document.getElementById('openOrderModal');
    const orderModal = document.getElementById('orderModal');
    const closeOrderModal = document.getElementById('closeOrderModal');
    const orderModalSummary = document.getElementById('orderModalSummary');
    const orderForm = document.getElementById('orderForm');
    const orderFormStatus = document.getElementById('orderFormStatus');
    const orderSubmit = document.getElementById('orderSubmit');
    const orderModalTitle = document.getElementById('order-modal-title');
    const checkoutMethodOptions = orderForm.querySelectorAll('input[name="checkoutMethod"]');
    const checkoutRequestOption = orderForm.querySelector('input[name="checkoutMethod"][value="request"]');
    const checkoutPaymentOption = orderForm.querySelector('input[name="checkoutMethod"][value="payment"]');
    const checkoutRequestDescription = document.getElementById('checkoutRequestDescription');
    const checkoutPaymentDescription = document.getElementById('checkoutPaymentDescription');
    const orderEmailField = document.getElementById('orderEmailField');
    const orderEmailInput = document.getElementById('orderEmail');
    const orderPaymentPopup = document.getElementById('orderPaymentPopup');
    const orderPaymentPopupClose = document.getElementById('orderPaymentPopupClose');
    const orderPaymentOpenLink = document.getElementById('orderPaymentOpenLink');
    if (!orderCart || !orderForm || orderFormInitialized) return;

    orderFormInitialized = true;
    const cart = new Map();
    let cartErrorMessage = '';
    let lastFocusedElement = null;
    let isCartOpen = false;
    let activeRequestId = '';
    let activeRequestFingerprint = '';
    let pendingPaymentConfirmationUrl = '';
    let pendingPaymentFingerprint = '';
    let paymentRevision = 0;
    let turnstileApiPromise = null;
    let turnstileWidgetPromise = null;
    let turnstileWidgetId = null;

    const turnstileContainer = document.getElementById('orderTurnstile');
    const turnstileError = document.getElementById('orderTurnstileError');

    function setTurnstileError(message = '') {
      if (turnstileError) turnstileError.textContent = message;
    }

    function getCheckoutMethod() {
      const selectedMethod = orderForm.querySelector('input[name="checkoutMethod"]:checked');
      return selectedMethod?.value === 'payment' ? 'payment' : 'request';
    }

    function updateCheckoutMethodUI() {
      const inStockItems = getCheckoutItems('payment');
      const backorderItems = getCheckoutItems('request');
      const hasInStockItems = inStockItems.length > 0;
      const hasBackorderItems = backorderItems.length > 0;

      if (checkoutPaymentOption) checkoutPaymentOption.disabled = !hasInStockItems;
      if (checkoutRequestOption) checkoutRequestOption.disabled = !hasBackorderItems;

      if (checkoutPaymentOption && checkoutPaymentOption.checked && !hasInStockItems &&
          hasBackorderItems && checkoutRequestOption) {
        checkoutRequestOption.checked = true;
      } else if (checkoutRequestOption && checkoutRequestOption.checked && !hasBackorderItems &&
                 hasInStockItems && checkoutPaymentOption) {
        checkoutPaymentOption.checked = true;
      }

      checkoutMethodOptions.forEach((input) => {
        const method = input.closest('.order-form__method');
        if (!method) return;

        method.classList.toggle('is-selected', input.checked && !input.disabled);
        method.classList.toggle('is-disabled', input.disabled);
      });

      if (checkoutRequestDescription) {
        const requestTotal = backorderItems.reduce((sum, item) =>
          sum + item.price * item.quantity, 0
        );
        checkoutRequestDescription.textContent = hasBackorderItems
          ? backorderItems.length + ' поз. · ' + formatPrice(requestTotal) +
            '. Без онлайн-оплаты, потребуется уточнение поставки.'
          : 'В корзине нет товаров под заказ.';
      }

      if (checkoutPaymentDescription) {
        const paymentTotal = inStockItems.reduce((sum, item) =>
          sum + item.price * item.quantity, 0
        );
        checkoutPaymentDescription.textContent = hasInStockItems
          ? inStockItems.length + ' поз. · ' + formatPrice(paymentTotal) +
            '. Тестовая оплата YooKassa — реальные деньги не списываются.'
          : 'В корзине нет товаров, доступных для онлайн-оплаты.';
      }

      const isOnlinePaymentSelected = getCheckoutMethod() === 'payment';
      const selectedItems = getCheckoutItems(isOnlinePaymentSelected ? 'payment' : 'request');

      if (orderEmailField && orderEmailInput) {
        orderEmailField.hidden = !isOnlinePaymentSelected;
        orderEmailInput.required = isOnlinePaymentSelected;

        if (!isOnlinePaymentSelected) {
          const emailError = document.getElementById('orderEmailError');
          if (emailError) emailError.textContent = '';
          orderEmailInput.setAttribute('aria-invalid', 'false');
          orderEmailInput.classList.remove('is-invalid');
        }
      }

      if (orderSubmit) {
        orderSubmit.disabled = selectedItems.length === 0;
        orderSubmit.textContent = isOnlinePaymentSelected
          ? 'Перейти к онлайн-оплате'
          : 'Отправить заявку под заказ';
      }

      renderModalSummary();
    }

    function clearPendingPayment() {
      const hadPendingPayment = Boolean(pendingPaymentConfirmationUrl);
      pendingPaymentConfirmationUrl = '';
      pendingPaymentFingerprint = '';
      paymentRevision += 1;

      if (hadPendingPayment) {
        setFormStatus('', '');
      }

      updateCheckoutMethodUI();
    }

    function openPaymentPopup() {
      if (!pendingPaymentConfirmationUrl || !orderPaymentPopup || !orderPaymentOpenLink) {
        return;
      }

      orderPaymentOpenLink.href = pendingPaymentConfirmationUrl;
      orderPaymentPopup.hidden = false;
      orderModal.inert = true;
      orderModal.setAttribute('aria-hidden', 'true');
      orderPaymentOpenLink.focus();
    }

    function closePaymentPopup(restoreFocus = true) {
      if (!orderPaymentPopup || orderPaymentPopup.hidden) return;

      orderPaymentPopup.hidden = true;
      orderModal.inert = false;
      orderModal.removeAttribute('aria-hidden');

      if (restoreFocus && !orderModal.hidden && orderSubmit) {
        orderSubmit.focus();
      }
    }

    function loadTurnstileApi() {
      if (window.turnstile) return Promise.resolve(window.turnstile);
      if (turnstileApiPromise) return turnstileApiPromise;

      turnstileApiPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script');

        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;

        script.onload = () => {
          if (window.turnstile) {
            resolve(window.turnstile);
          } else {
            reject(new Error('Turnstile API did not initialize.'));
          }
        };

        script.onerror = () => {
          script.remove();
          reject(new Error('Turnstile API failed to load.'));
        };

        document.head.appendChild(script);
      }).catch((error) => {
        turnstileApiPromise = null;
        throw error;
      });

      return turnstileApiPromise;
    }

    function resetTurnstileWidget() {
      if (turnstileWidgetId === null || !window.turnstile) return;

      try {
        window.turnstile.reset(turnstileWidgetId);
      } catch (error) {
        console.warn('Unable to reset Turnstile widget:', error);
      }

      setTurnstileError('');
    }

    function initializeTurnstileWidget() {
      if (!CONFIG.TURNSTILE_SITE_KEY) return Promise.resolve();

      if (!turnstileContainer) {
        return Promise.reject(new Error('Turnstile container is missing.'));
      }

      if (turnstileWidgetId !== null) {
        resetTurnstileWidget();
        return Promise.resolve();
      }

      if (turnstileWidgetPromise) return turnstileWidgetPromise;

      turnstileWidgetPromise = loadTurnstileApi()
        .then((turnstile) => {
          if (orderModal.hidden) {
            turnstileWidgetPromise = null;
            return;
          }

          if (turnstileWidgetId !== null) return;

          turnstileWidgetId = turnstile.render(turnstileContainer, {
            sitekey: CONFIG.TURNSTILE_SITE_KEY,
            action: 'order_submit',
            theme: 'auto',
            size: 'flexible',
            callback: () => setTurnstileError(''),
            'expired-callback': () => {
              setTurnstileError('Проверка истекла. Пройдите её ещё раз.');
            },
            'error-callback': () => {
              setTurnstileError('Не удалось загрузить проверку. Проверьте соединение и попробуйте снова.');
            }
          });
        })
        .catch((error) => {
          turnstileWidgetPromise = null;
          throw error;
        });

      return turnstileWidgetPromise;
    }

    function loadCart() {
      try {
        const storedCart = JSON.parse(localStorage.getItem(CONFIG.CART_STORAGE_KEY) || '[]');
        if (!Array.isArray(storedCart)) return;

        storedCart.forEach((item) => {
          const product = item && PRODUCTS[item.id];
          if (!product ||
              !Number.isInteger(item.quantity) ||
              item.quantity < 1 ||
              item.quantity > CONFIG.MAX_QUANTITY) {
            return;
          }

          if (product.status === 'Под заказ') {
            cart.set(item.id, item.quantity);
            return;
          }

          if (product.status === 'В наличии' && product.stock > 0) {
            cart.set(item.id, Math.min(item.quantity, product.stock));
          }
        });

        saveCart();
      } catch (error) {
        try {
          localStorage.removeItem(CONFIG.CART_STORAGE_KEY);
        } catch (storageError) {
          // localStorage недоступен, поэтому корзина остаётся только в памяти.
        }
      }
    }

    function saveCart() {
      try {
        const storedCart = Array.from(cart.entries()).map(([id, quantity]) => ({
          id,
          quantity
        }));

        localStorage.setItem(CONFIG.CART_STORAGE_KEY, JSON.stringify(storedCart));
      } catch (error) {
        // Корзина продолжает работать в памяти, даже если localStorage недоступен.
      }
    }

    function getCartItems() {
      return Array.from(cart.entries()).map(([id, quantity]) => ({
        id,
        quantity,
        ...PRODUCTS[id]
      }));
    }

    function getCartTotal() {
      return getCartItems().reduce((total, item) => total + item.price * item.quantity, 0);
    }

    function renderCart() {
      const items = getCartItems();
      const totalQuantity = items.reduce((total, item) => total + item.quantity, 0);
      headerCartCount.textContent = String(totalQuantity);
      headerCart.setAttribute('aria-expanded', String(isCartOpen));
      orderCart.hidden = false;
      orderCart.inert = !isCartOpen;
      orderCart.setAttribute('aria-hidden', String(!isCartOpen));

      const cartNotice = cartErrorMessage
        ? '<p class="order-form__status is-error" role="status">' + escapeHtml(cartErrorMessage) + '</p>'
        : '';

      if (items.length === 0) {
        orderCartItems.innerHTML = cartNotice +
          '<div class="order-cart__empty"><strong>Корзина пуста</strong><span>Добавьте товар из ассортимента, чтобы оформить заказ.</span></div>';
      } else {
        orderCartItems.innerHTML = cartNotice + items.map((item) => {
          const canIncrease = item.status === 'В наличии' && item.stock !== null &&
            item.quantity < Math.min(CONFIG.MAX_QUANTITY, item.stock);

          return `
            <div class="order-cart__item">
              <div class="order-cart__product">
                <strong>${escapeHtml(item.name)}</strong>
                <span class="order-cart__availability ${escapeHtml(getStatusClass(item.status))}">${escapeHtml(item.status)}</span>
                <button type="button" class="order-cart__remove-btn" data-cart-action="remove" data-product-id="${escapeHtml(item.id)}" aria-label="Удалить ${escapeHtml(item.name)} из корзины">×</button>
              </div>
              <div class="order-cart__details">
                <div class="order-cart__price">
                  <span>${formatPrice(item.price)}</span>
                </div>
                <div class="order-cart__controls">
                  <strong>${formatPrice(item.price * item.quantity)}</strong>
                  <button type="button" class="order-cart__quantity-btn" data-cart-action="decrease" data-product-id="${escapeHtml(item.id)}" aria-label="Уменьшить количество ${escapeHtml(item.name)}"${stockCheckInProgress.has(item.id) ? ' disabled' : ''}>−</button>
                  <span aria-label="Количество: ${item.quantity}">${item.quantity}</span>
                  <button type="button" class="order-cart__quantity-btn" data-cart-action="increase" data-product-id="${escapeHtml(item.id)}" aria-label="Увеличить количество ${escapeHtml(item.name)}"${!canIncrease || stockCheckInProgress.has(item.id) ? ' disabled' : ''}>+</button>
                </div>
              </div>
            </div>
          `;
        }).join('');
      }
      orderCartTotal.textContent = `${formatPrice(getCartTotal())}`;
    }

    async function refreshProductStock(productId) {
      const stockInfo = await requestProductStock(productId);
      const product = PRODUCTS[productId];
      if (!product) throw new Error('Товар больше не доступен.');

      product.stock = stockInfo.available;
      product.status = stockInfo.status;
      product.availabilityStatus = stockInfo.status;
      product.statusClass = getStatusClass(stockInfo.status);
      renderCatalog();
      renderCart();

      return product.stock;
    }

    async function addProduct(productId) {
      const product = PRODUCTS[productId];
      if (!product || product.status !== 'В наличии' ||
          product.stock === null || stockCheckInProgress.has(productId)) return;

      stockCheckInProgress.add(productId);
      cartErrorMessage = '';
      renderCatalog();
      renderCart();

      try {
        await refreshProductStock(productId);
        const refreshedProduct = PRODUCTS[productId];

        if (!refreshedProduct || refreshedProduct.status !== 'В наличии') {
          throw new Error('Товар закончился. Сейчас он доступен только под заказ.');
        }

        const currentQuantity = cart.get(productId) || 0;
        if (currentQuantity >= CONFIG.MAX_QUANTITY) {
          throw new Error('Достигнуто максимальное количество товара в корзине.');
        }

        if (currentQuantity >= refreshedProduct.stock) {
          throw new Error('Свободный остаток этого товара уже добавлен в корзину.');
        }
        cart.set(productId, Math.min(currentQuantity + 1, refreshedProduct.stock));

        cartErrorMessage = '';
        saveCart();
        isCartOpen = true;
        setBodyScrollLock(SCROLL_LOCKS.MOBILE_CART, window.innerWidth <= 600);
      } catch (error) {
        cartErrorMessage = error.message || 'Не удалось добавить товар. Обновите страницу и попробуйте снова.';
        console.error('Не удалось добавить товар в корзину:', error);
      } finally {
        stockCheckInProgress.delete(productId);
        renderCatalog();
        renderCart();
      }
    }

    function openCart() {
      if (cart.size === 0) return;
      isCartOpen = true;
      setBodyScrollLock(SCROLL_LOCKS.MOBILE_CART, window.innerWidth <= 600);
      renderCart();
    }

    function closeCart() {
      isCartOpen = false;
      setBodyScrollLock(SCROLL_LOCKS.MOBILE_CART, false);
      renderCart();
    }

    async function updateQuantity(productId, delta) {
      if (!cart.has(productId)) return;

      if (delta < 0) {
        if (stockCheckInProgress.has(productId)) return;
        cart.set(productId, Math.max(1, cart.get(productId) - 1));
        cartErrorMessage = '';
        saveCart();
        renderCart();
        return;
      }

      if (stockCheckInProgress.has(productId)) return;
      stockCheckInProgress.add(productId);
      cartErrorMessage = '';
      renderCart();

      try {
        await refreshProductStock(productId);
        if (!cart.has(productId)) return;

        const product = PRODUCTS[productId];
        const currentQuantity = cart.get(productId) || 0;

        if (!product || !['В наличии', 'Под заказ'].includes(product.status)) {
          throw new Error('Товар больше недоступен для заказа.');
        }

        if (product.status !== 'В наличии') {
          throw new Error('Товар закончился. Увеличить количество можно только для товара в наличии.');
        }
        if (currentQuantity > product.stock) {
          cart.set(productId, product.stock);
          throw new Error('Количество скорректировано по актуальному остатку.');
        }
        if (currentQuantity >= product.stock || currentQuantity >= CONFIG.MAX_QUANTITY) {
          throw new Error('Больше свободных единиц этого товара нет.');
        }
        cart.set(productId, currentQuantity + 1);

        cartErrorMessage = '';
        saveCart();
      } catch (error) {
        cartErrorMessage = error.message || 'Не удалось изменить количество товара.';
        console.error('Не удалось изменить количество товара:', error);
      } finally {
        stockCheckInProgress.delete(productId);
        renderCart();
        renderCatalog();
      }
    }

    function removeProduct(productId) {
      if (!cart.has(productId)) return;
      cart.delete(productId);
      cartErrorMessage = '';
      saveCart();

      if (cart.size === 0) {
        closeCart();
        return;
      }

      renderCart();
    }

    function clearCart() {
      clearPendingPayment();
      cart.clear();
      saveCart();
      isCartOpen = false;
      setBodyScrollLock(SCROLL_LOCKS.MOBILE_CART, false);
      renderCart();
    }

    function getCheckoutItems(method) {
      return getCartItems().filter(function(item) {
        return method === 'payment'
          ? item.status === 'В наличии'
          : item.status === 'Под заказ';
      });
    }

    function removeCartItems(items) {
      items.forEach(function(item) {
        const currentQuantity = cart.get(item.id) || 0;
        const remainingQuantity = currentQuantity - item.quantity;
        if (remainingQuantity > 0) {
          cart.set(item.id, remainingQuantity);
        } else {
          cart.delete(item.id);
        }
      });
      saveCart();
      renderCart();
    }

    function renderModalSummary() {
      const method = getCheckoutMethod();
      const items = getCheckoutItems(method);
      const total = items.reduce(function(sum, item) {
        return sum + item.price * item.quantity;
      }, 0);
      const title = method === 'payment'
        ? 'Товары для онлайн-оплаты'
        : 'Товары для заявки под заказ';

      const itemMarkup = items.map((item) => `
        <div class="order-modal__summary-item">
          <span>${escapeHtml(item.name)} × ${item.quantity}</span>
          <strong>${formatPrice(item.price * item.quantity)}</strong>
        </div>
      `).join('');

      orderModalSummary.innerHTML = `
        <p class="order-modal__summary-heading">${title}</p>
        ${itemMarkup || '<p class="order-modal__summary-empty">Для выбранного способа оформления товаров нет.</p>'}
        <div class="order-modal__summary-total">
          <span>Итого</span>
          <strong>${formatPrice(total)}</strong>
        </div>
      `;
    }

    function setFormStatus(message, type) {
      orderFormStatus.textContent = message || '';
      orderFormStatus.className = 'order-form__status' +
        (type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : '');
    }

    const formFields = {
      name: {
        input: document.getElementById('orderName'),
        error: document.getElementById('orderNameError'),
        validate(value) {
          if (!value) return 'Введите ФИО.';
          if (value.length < 2) return 'ФИО должно содержать минимум 2 символа.';
          if (value.length > 80) return 'ФИО не должно превышать 80 символов.';
          if (!/^[\p{L}\p{M}][\p{L}\p{M}'’ -]*$/u.test(value)) {
            return 'Используйте только буквы, пробелы и дефисы.';
          }
          return '';
        }
      },
      phone: {
        input: document.getElementById('orderPhone'),
        error: document.getElementById('orderPhoneError'),
        validate(value) {
          if (!value) return 'Введите номер телефона.';
          if (!/^[+]?\d[\d\s().-]{6,28}\d$/.test(value)) {
            return 'Введите корректный номер телефона.';
          }
          return '';
        }
      },
      email: {
        input: document.getElementById('orderEmail'),
        error: document.getElementById('orderEmailError'),
        validate(value) {
          if (getCheckoutMethod() !== 'payment') return '';
          if (!value) return 'Укажите Email для получения подтверждения оплаты.';
          if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
            return 'Введите корректный Email.';
          }
          return '';
        }
      },
      address: {
        input: document.getElementById('orderAddress'),
        error: document.getElementById('orderAddressError'),
        validate(value) {
          if (!value) return 'Введите адрес доставки.';
          if (value.length < 5) return 'Введите полный адрес доставки.';
          if (value.length > 200) return 'Адрес не должен превышать 200 символов.';
          return '';
        }
      },
      comment: {
        input: document.getElementById('orderComment'),
        error: document.getElementById('orderCommentError'),
        validate(value) {
          if (value.length > 500) return 'Комментарий не должен превышать 500 символов.';
          return '';
        }
      }
    };

    function validateField(field) {
      const value = field.input.value.trim();
      const message = field.validate(value);

      field.error.textContent = message;
      field.input.setAttribute('aria-invalid', String(Boolean(message)));
      field.input.classList.toggle('is-invalid', Boolean(message));

      return !message;
    }

    const personalDataConsentInput = document.getElementById('orderPersonalDataConsent');
    const personalDataConsentError = document.getElementById('orderPersonalDataConsentError');

    function validateOrderForm(focusInvalidField = false) {
      let isValid = true;
      let firstInvalidField = null;

      Object.values(formFields).forEach((field) => {
        const fieldIsValid = validateField(field);
        if (!fieldIsValid) {
          isValid = false;
          if (!firstInvalidField) firstInvalidField = field.input;
        }
      });

      const hasPersonalDataConsent = personalDataConsentInput.checked;
      personalDataConsentError.textContent = hasPersonalDataConsent
        ? ''
        : 'Необходимо дать согласие на обработку персональных данных.';
      personalDataConsentInput.setAttribute('aria-invalid', String(!hasPersonalDataConsent));

      if (!hasPersonalDataConsent) {
        isValid = false;
        if (!firstInvalidField) firstInvalidField = personalDataConsentInput;
      }

      if (!isValid && focusInvalidField && firstInvalidField) {
        firstInvalidField.focus();
        setFormStatus('Проверьте данные в форме.', 'error');
      }

      return isValid;
    }

    function openModal() {
      if (cart.size === 0) return;
      lastFocusedElement = document.activeElement;
      setFormStatus('', '');
      orderModal.hidden = false;
      setBodyScrollLock(SCROLL_LOCKS.ORDER_MODAL, true);

      const hasInStockItems = getCheckoutItems('payment').length > 0;
      if (checkoutPaymentOption) checkoutPaymentOption.checked = hasInStockItems;
      if (checkoutRequestOption) checkoutRequestOption.checked = !hasInStockItems;

      updateCheckoutMethodUI();
      document.getElementById('orderName').focus();

      if (orderModalTitle) orderModalTitle.textContent = 'Оформление заказа';

      if (CONFIG.TURNSTILE_SITE_KEY) {
        initializeTurnstileWidget().catch((error) => {
          console.error('Turnstile initialization failed:', error);
          setTurnstileError('Не удалось загрузить проверку безопасности. Попробуйте обновить страницу.');
        });
      }
    }

    function closeModal() {
      orderModal.hidden = true;
      resetTurnstileWidget();
      setBodyScrollLock(SCROLL_LOCKS.ORDER_MODAL, false);
      if (lastFocusedElement) lastFocusedElement.focus();
    }

    Object.values(formFields).forEach((field) => {
      field.input.addEventListener('blur', () => validateField(field));
      field.input.addEventListener('input', () => {
        if (field.input.classList.contains('is-invalid')) validateField(field);
      });
    });

    personalDataConsentInput.addEventListener('change', () => {
      const isChecked = personalDataConsentInput.checked;
      personalDataConsentError.textContent = '';
      personalDataConsentInput.setAttribute('aria-invalid', String(!isChecked));
    });

    const productCatalog = document.getElementById('productCatalog');

    if (productCatalog) {
      productCatalog.addEventListener('click', function(event) {
        const button = event.target.closest('.product-order-btn');
        if (!button) return;
        addProduct(button.dataset.productId);
      });
    }

    orderCartItems.addEventListener('click', function(event) {
      const button = event.target.closest('[data-cart-action]');
      if (!button) return;
      const action = button.dataset.cartAction;
      if (action === 'remove') {
        removeProduct(button.dataset.productId);
        return;
      }
      const delta = action === 'increase' ? 1 : -1;
      updateQuantity(button.dataset.productId, delta);
    });

    orderCartClose.addEventListener('click', closeCart);
    headerCart.addEventListener('click', openCart);
    openOrderModal.addEventListener('click', openModal);
    closeOrderModal.addEventListener('click', closeModal);
    checkoutMethodOptions.forEach((input) => {
      input.addEventListener('change', () => {
        updateCheckoutMethodUI();
        setFormStatus('', '');
      });
    });
    orderForm.addEventListener('input', (event) => {
      const orderFields = ['name', 'phone', 'address', 'comment', 'email', 'fax_number'];
      if (orderFields.includes(event.target.name)) clearPendingPayment();
    });
    orderForm.addEventListener('change', (event) => {
      const orderFields = ['name', 'phone', 'address', 'comment', 'email', 'fax_number'];
      if (orderFields.includes(event.target.name)) clearPendingPayment();
    });
    updateCheckoutMethodUI();

    orderModal.addEventListener('click', function(event) {
      if (event.target.hasAttribute('data-order-modal-close')) closeModal();
    });

    if (orderPaymentPopup && orderPaymentPopupClose && orderPaymentOpenLink) {
      orderPaymentPopupClose.addEventListener('click', function() {
        closePaymentPopup();
      });

      orderPaymentOpenLink.addEventListener('click', function() {
        // Keep the customer details and pending payment so the other cart group
        // can still be submitted from this tab.
        closePaymentPopup(false);
        setTurnstileError('');
        resetTurnstileWidget();
      });
    }

    document.addEventListener('keydown', function(event) {
      if (orderPaymentPopup && !orderPaymentPopup.hidden) {
        if (event.key === 'Escape') {
          event.preventDefault();
          return;
        }

        if (event.key !== 'Tab') return;

        const popupFocusableElements = orderPaymentPopup.querySelectorAll(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );

        if (!popupFocusableElements.length) return;

        const firstPopupFocusableElement = popupFocusableElements[0];
        const lastPopupFocusableElement =
          popupFocusableElements[popupFocusableElements.length - 1];

        if (event.shiftKey && document.activeElement === firstPopupFocusableElement) {
          event.preventDefault();
          lastPopupFocusableElement.focus();
        } else if (
          !event.shiftKey &&
          document.activeElement === lastPopupFocusableElement
        ) {
          event.preventDefault();
          firstPopupFocusableElement.focus();
        }

        return;
      }

      if (orderModal.hidden) return;

      if (event.key === 'Escape') {
        closeModal();
        return;
      }

      if (event.key !== 'Tab') return;

      const focusableElements = orderModal.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );

      if (!focusableElements.length) return;

      const firstFocusableElement = focusableElements[0];
      const lastFocusableElement = focusableElements[focusableElements.length - 1];

      if (event.shiftKey && document.activeElement === firstFocusableElement) {
        event.preventDefault();
        lastFocusableElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastFocusableElement) {
        event.preventDefault();
        firstFocusableElement.focus();
      }
    });

    function syncCartFromStorage() {
      cart.clear();

      try {
        const storedCart = JSON.parse(localStorage.getItem(CONFIG.CART_STORAGE_KEY) || '[]');
        if (Array.isArray(storedCart)) {
          storedCart.forEach((item) => {
            const product = item && PRODUCTS[item.id];
            if (!product ||
                !Number.isInteger(item.quantity) ||
                item.quantity < 1 ||
                item.quantity > CONFIG.MAX_QUANTITY) return;

            if (product.status === 'Под заказ') {
              cart.set(item.id, item.quantity);
            } else if (product.status === 'В наличии' && product.stock > 0) {
              cart.set(item.id, Math.min(item.quantity, product.stock));
            }
          });
        }
      } catch (error) {
        console.error('Не удалось синхронизировать корзину:', error);
      }

      saveCart();
      if (cart.size === 0) {
        isCartOpen = false;
        setBodyScrollLock(SCROLL_LOCKS.MOBILE_CART, false);
      }
      renderCart();
      updateCheckoutMethodUI();
    }

    window.addEventListener('storage', function(event) {
      if (event.key && event.key.indexOf(PENDING_PAYMENT_CART_PREFIX) === 0 &&
          event.newValue === null) {
        clearPendingPayment();
        return;
      }

      if (event.key !== CONFIG.CART_STORAGE_KEY) return;
      // A cart update in another tab may affect only backorder items.
      // Keep the payment link; its item/contact fingerprint is checked on submit.
      syncCartFromStorage();
    });

    window.addEventListener('e-hookah-cart-updated', function() {
      syncCartFromStorage();
    });

    window.addEventListener('resize', function() {
      setBodyScrollLock(SCROLL_LOCKS.MOBILE_CART, isCartOpen && window.innerWidth <= 600);
    });

    orderForm.addEventListener('submit', async function(event) {
      event.preventDefault();

      if (cart.size === 0) {
        setFormStatus('Корзина пуста. Добавьте товары перед оформлением.', 'error');
        return;
      }

      if (!validateOrderForm(true)) return;

      if (!ORDER_ENDPOINT) {
        setFormStatus('Форма заказа пока не подключена к Google Apps Script.', 'error');
        return;
      }

      const isOnlinePayment = getCheckoutMethod() === 'payment';
      const checkoutMethod = isOnlinePayment ? 'payment' : 'request';
      const selectedBeforeRefresh = getCheckoutItems(checkoutMethod);

      if (!selectedBeforeRefresh.length) {
        setFormStatus(
          isOnlinePayment
            ? 'В корзине нет товаров, доступных для онлайн-оплаты.'
            : 'В корзине нет товаров под заказ.',
          'error'
        );
        updateCheckoutMethodUI();
        return;
      }

      const formData = new FormData(orderForm);
      const pendingFingerprintPayload = {
        website: String(formData.get('fax_number') || '').trim(),
        items: selectedBeforeRefresh.map((item) => ({
          id: item.id,
          quantity: item.quantity
        })),
        name: String(formData.get('name') || '').trim(),
        phone: String(formData.get('phone') || '').trim(),
        address: String(formData.get('address') || '').trim(),
        comment: String(formData.get('comment') || '').trim()
      };

      if (isOnlinePayment) {
        pendingFingerprintPayload.email = String(formData.get('email') || '').trim();
      }

      const pendingRequestFingerprint = JSON.stringify({
        ...pendingFingerprintPayload,
        checkoutMethod: checkoutMethod
      });

      // A pending payment already owns a stock reservation. Reopen its original
      // confirmation link instead of treating its reserved units as backorder.
      if (isOnlinePayment && pendingPaymentConfirmationUrl &&
          pendingPaymentFingerprint === pendingRequestFingerprint) {
        openPaymentPopup();
        return;
      }

      if (isOnlinePayment && pendingPaymentConfirmationUrl) {
        clearPendingPayment();
      }

      const selectionSignature = function(items) {
        return JSON.stringify(items.map(function(item) {
          return { id: item.id, quantity: item.quantity };
        }));
      };
      const expectedSelection = selectionSignature(selectedBeforeRefresh);

      // Refresh only the group being submitted. The other group may contain
      // units reserved by this same browser's pending YooKassa payment.
      try {
        await Promise.all(selectedBeforeRefresh.map(function(item) {
          return refreshProductStock(item.id);
        }));
      } catch (error) {
        setFormStatus(
          error.message || 'Не удалось обновить наличие товаров. Попробуйте ещё раз.',
          'error'
        );
        return;
      }

      const selectedItems = getCheckoutItems(checkoutMethod);
      if (selectionSignature(selectedItems) !== expectedSelection ||
          (isOnlinePayment && selectedItems.some(function(item) {
            return item.quantity > item.stock;
          }))) {
        updateCheckoutMethodUI();
        setFormStatus(
          'Наличие изменилось. Проверьте обновлённый состав и выберите нужное действие ещё раз.',
          'error'
        );
        return;
      }

      if (isOnlinePayment && selectedItems.some(item => item.status !== 'В наличии')) {
        setFormStatus('Оплатить можно только товары, которые сейчас есть в наличии.', 'error');
        return;
      }

      if (!isOnlinePayment && selectedItems.some(item => item.status !== 'Под заказ')) {
        setFormStatus('Заявка принимается только на товары со статусом «Под заказ». Обновите состав.', 'error');
        return;
      }

      const payload = {
        website: String(formData.get('fax_number') || '').trim(),
        items: selectedItems.map((item) => ({
          id: item.id,
          quantity: item.quantity
        })),
        name: String(formData.get('name') || '').trim(),
        phone: String(formData.get('phone') || '').trim(),
        address: String(formData.get('address') || '').trim(),
        comment: String(formData.get('comment') || '').trim()
      };

      if (isOnlinePayment) {
        payload.email = String(formData.get('email') || '').trim();
      } else {
        payload.checkoutType = 'backorder_request';
      }

      const requestFingerprint = JSON.stringify({
        ...payload,
        checkoutMethod: checkoutMethod
      });

      const submittedPaymentRevision = paymentRevision;
      let turnstileToken = '';

      if (CONFIG.TURNSTILE_SITE_KEY) {
        if (turnstileWidgetId === null) {
          try {
            await initializeTurnstileWidget();
          } catch (error) {
            console.error('Turnstile initialization failed:', error);
            setTurnstileError('Не удалось загрузить проверку безопасности. Попробуйте обновить страницу.');
            return;
          }
        }

        try {
          turnstileToken = window.turnstile && turnstileWidgetId !== null
            ? window.turnstile.getResponse(turnstileWidgetId)
            : '';
        } catch (error) {
          turnstileToken = '';
        }

        if (!turnstileToken) {
          setTurnstileError('Подтвердите проверку безопасности перед отправкой.');
          return;
        }
      }

      if (!activeRequestId || activeRequestFingerprint !== requestFingerprint) {
        activeRequestId = createOrderRequestId();
        activeRequestFingerprint = requestFingerprint;
      }

      if (isOnlinePayment) {
        payload.action = 'create_yookassa_payment';
        payload.request_id = activeRequestId;
        payload.turnstile_token = turnstileToken;
      } else {
        payload.requestId = activeRequestId;
        if (turnstileToken) payload.turnstileToken = turnstileToken;
      }

      orderSubmit.disabled = true;
      orderSubmit.classList.add('is-loading');
      orderSubmit.setAttribute('aria-busy', 'true');
      orderSubmit.textContent = isOnlinePayment
        ? 'Создаём платёж'
        : 'Отправляем заявку';
      setFormStatus('', '');

      const controller = new AbortController();
      const timeoutId = window.setTimeout(function() {
        controller.abort();
      }, CONFIG.ORDER_TIMEOUT_MS);

      try {
        const response = await fetch(ORDER_ENDPOINT, {
          method: 'POST',
          redirect: 'follow',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8'
          },
          body: JSON.stringify(payload),
          signal: controller.signal
        });

        const result = await response.json().catch(() => null);
        if (!response.ok || !result?.success) {
          throw new Error(result?.message || result?.error || 'Request failed');
        }

        if (isOnlinePayment) {
          const payment = result.payment;
          if (!payment || !payment.order_id) {
            throw new Error('Сервис не вернул идентификатор платежа. Проверьте статус заказа.');
          }

          persistPendingPaymentItems(payment.order_id, selectedItems);

          if (payment.status === 'succeeded') {
            finalizePaidCartItems(payment.order_id);
            setFormStatus('Оплата подтверждена. Оплаченные товары удалены из корзины.', 'success');
            activeRequestId = '';
            activeRequestFingerprint = '';
            return;
          }

          if (!payment.confirmation_url) {
            throw new Error('Не удалось получить ссылку на оплату. Обновите страницу и попробуйте снова.');
          }

          if (submittedPaymentRevision !== paymentRevision) {
            throw new Error('Данные покупателя изменились во время создания платежа. Проверьте данные и повторите попытку.');
          }

          pendingPaymentConfirmationUrl = payment.confirmation_url;
          pendingPaymentFingerprint = requestFingerprint;
          setFormStatus('Платёж сформирован. Продолжите оплату в открывшемся окне.', 'success');
          openPaymentPopup();
          return;
        }

        removeCartItems(selectedItems);
        activeRequestId = '';
        activeRequestFingerprint = '';
        updateCheckoutMethodUI();
        setFormStatus(
          cart.size > 0
            ? 'Заявка на товары под заказ отправлена. Остальные товары остались в корзине.'
            : 'Заявка на товары под заказ отправлена. Мы свяжемся с вами.',
          'success'
        );

        if (cart.size === 0) {
          window.setTimeout(closeModal, 3000);
        }
      } catch (error) {
        if (error.name === 'AbortError') {
          setFormStatus('Сервис не ответил вовремя. Проверьте соединение и попробуйте ещё раз.', 'error');
        } else {
          const fallbackMessage = isOnlinePayment
            ? 'Не удалось создать платёж. Попробуйте ещё раз.'
            : 'Не удалось отправить заявку. Попробуйте ещё раз или свяжитесь с нами по телефону.';
          setFormStatus(
            error.message && error.message !== 'Request failed'
              ? error.message
              : fallbackMessage,
            'error'
          );
        }
      } finally {
        window.clearTimeout(timeoutId);
        resetTurnstileWidget();
        orderSubmit.classList.remove('is-loading');
        orderSubmit.removeAttribute('aria-busy');
        updateCheckoutMethodUI();
      }
    });

    loadCart();
    renderCart();
  }


  function initYooKassaPaymentReturn() {
    const params = new URLSearchParams(window.location.search);
    const orderId = params.get('order_id');
    const statusToken = params.get('payment_status_token');

    if (!orderId || !statusToken) return;

    const container = document.getElementById('paymentResult');
    const message = document.getElementById('paymentResultMessage');
    const closeButton = document.getElementById('paymentResultClose');

    if (!container || !message) return;

    container.hidden = false;
    message.textContent = 'Проверяем статус тестового платежа…';

    if (closeButton) {
      closeButton.addEventListener('click', () => {
        container.hidden = true;
      });
    }

    // Remove the one-time status token from the visible URL and browser history.
    const cleanUrl = new URL(window.location.href);
    cleanUrl.searchParams.delete('order_id');
    cleanUrl.searchParams.delete('payment_status_token');
    window.history.replaceState(
      window.history.state,
      document.title,
      cleanUrl.pathname + cleanUrl.search + cleanUrl.hash
    );

    let attempts = 0;

    function requestStatus() {
      attempts += 1;

      const callbackName =
        'eHookahPaymentStatus_' + Date.now() + '_' + attempts;
      const script = document.createElement('script');
      const url = new URL(CONFIG.CATALOG_ENDPOINT);
      let finished = false;
      let timeoutId = null;

      function cleanup() {
        if (finished) return;
        finished = true;
        if (timeoutId) window.clearTimeout(timeoutId);
        delete window[callbackName];
        script.remove();
      }

      function showStatus(result) {
        cleanup();

        if (!result || !result.success || !result.payment) {
          message.textContent = 'Не удалось проверить статус платежа. Обновите страницу позже.';
          return;
        }

        const payment = result.payment;
        const amount = new Intl.NumberFormat('ru-RU', {
          style: 'currency',
          currency: payment.currency || 'RUB'
        }).format(Number(payment.amount || 0));

        if (payment.status === 'succeeded') {
          finalizePaidCartItems(orderId);
          message.textContent =
            'Тестовый платёж подтверждён на сумму ' + amount +
            '. Реальные деньги не списаны. Оплаченные товары удалены из корзины.';
          container.classList.add('is-success');
          return;
        }

        if (payment.status === 'canceled') {
          clearPendingPaymentItems(orderId);
          message.textContent =
            'Тестовый платёж отменён или не завершён. Средства не списаны. Товары остались в корзине.';
          container.classList.add('is-error');
          return;
        }

        if (attempts < 5) {
          message.textContent = 'Платёж ещё обрабатывается. Проверяем статус…';
          window.setTimeout(requestStatus, 2000);
          return;
        }

        message.textContent =
          'Статус платежа пока не подтверждён. Проверьте его позже.';
      }

      window[callbackName] = showStatus;
      url.searchParams.set('action', 'yookassa_payment_status');
      url.searchParams.set('order_id', orderId);
      url.searchParams.set('status_token', statusToken);
      url.searchParams.set('callback', callbackName);

      script.src = url.toString();
      script.onerror = function() {
        showStatus(null);
      };

      timeoutId = window.setTimeout(function() {
        showStatus(null);
      }, 12000);

      document.head.appendChild(script);
    }

    requestStatus();
  }

  function initCookieConsent() {
    const banner = document.getElementById('cookieConsent');
    const acceptButton = document.getElementById('cookieConsentAccept');
    const detailsLinks = document.querySelectorAll('[data-cookie-consent-open]');
    const detailsModal = document.getElementById('cookieConsentDetails');
    const consentContent = document.getElementById('cookieConsentDetailsContent');
    const modalDialog = detailsModal ? detailsModal.querySelector('.cookie-consent-modal__dialog') : null;
    const modalCloseButtons = detailsModal ? detailsModal.querySelectorAll('button.cookie-consent-modal__close[data-cookie-consent-close]') : [];
    let previousFocus = null;
    let previousBodyOverflow = '';
    let consentDocumentLoaded = false;
    let consentDocumentLoading = false;

    if (!detailsModal || !consentContent || !modalDialog) return;

    if (banner && acceptButton) {
      let consentAccepted = false;

      try {
        consentAccepted = window.localStorage.getItem('e-hookah-cookie-consent') === 'accepted';
      } catch (error) {
        // Если хранилище недоступно, баннер остаётся доступен для текущего сеанса.
      }

      if (consentAccepted) {
        banner.hidden = true;
      } else {
        acceptButton.addEventListener('click', function() {
          try {
            window.localStorage.setItem('e-hookah-cookie-consent', 'accepted');
          } catch (error) {
            // При недоступном хранилище согласие действует только до перезагрузки страницы.
          }

          banner.hidden = true;
        });
      }
    }

    function showConsentLoadError() {
      consentContent.replaceChildren();

      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = 'Не удалось загрузить текст согласия. Проверьте подключение и попробуйте ещё раз.';

      const retryButton = document.createElement('button');
      retryButton.className = 'btn btn-primary';
      retryButton.type = 'button';
      retryButton.textContent = 'Повторить загрузку';
      retryButton.addEventListener('click', loadConsentDocument);

      consentContent.append(message, retryButton);
    }

    function loadConsentDocument() {
      if (consentDocumentLoaded || consentDocumentLoading) return;

      if (!CONFIG.CATALOG_ENDPOINT) {
        showConsentLoadError();
        return;
      }

      consentDocumentLoading = true;
      consentContent.textContent = 'Загружаем текст согласия...';

      const callbackName = 'eHookahConsent_' + createOrderRequestId();
      const script = document.createElement('script');
      const url = new URL(CONFIG.CATALOG_ENDPOINT);
      let finished = false;
      let timeoutId = null;

      function cleanup() {
        if (finished) return;
        finished = true;

        if (timeoutId) window.clearTimeout(timeoutId);
        delete window[callbackName];
        script.remove();
        consentDocumentLoading = false;
      }

      function fail(error) {
        cleanup();
        if (error) console.error('Не удалось загрузить документ согласия из Google Apps Script:', error);
        showConsentLoadError();
      }

      window[callbackName] = function(result) {
        if (finished) return;

        if (!result || result.success !== true ||
            typeof result.html !== 'string' ||
            !result.html.trim() ||
            result.html.length > 50000 ||
            !result.html.includes('id="cookieConsentModalTitle"')) {
          fail(new Error('Google Apps Script вернул некорректный документ согласия.'));
          return;
        }

        // HTML документа формируется в исходном коде нашего Apps Script и не содержит пользовательского ввода.
        consentContent.innerHTML = result.html;
        consentDocumentLoaded = true;
        cleanup();
      };

      url.searchParams.set('action', 'cookie_consent');
      url.searchParams.set('callback', callbackName);

      script.onerror = function() {
        fail(new Error('Не удалось выполнить JSONP-запрос документа согласия.'));
      };

      timeoutId = window.setTimeout(function() {
        fail(new Error('Превышено время ожидания документа согласия.'));
      }, CONFIG.CONSENT_TIMEOUT_MS);

      script.src = url.toString();
      document.head.appendChild(script);
    }

    function openDetailsModal() {
      if (!detailsModal.hidden) return;

      previousFocus = document.activeElement;
      previousBodyOverflow = document.body.style.overflow;
      detailsModal.hidden = false;
      detailsModal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';

      loadConsentDocument();

      const firstFocusableElement = detailsModal.querySelector(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
      );
      (firstFocusableElement || modalDialog).focus();
    }

    function closeDetailsModal() {
      detailsModal.hidden = true;
      detailsModal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = previousBodyOverflow;

      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
    }

    detailsLinks.forEach(function(link) {
      link.addEventListener('click', function(event) {
        event.preventDefault();
        openDetailsModal();
      });
    });

    modalCloseButtons.forEach(function(button) {
      button.addEventListener('click', closeDetailsModal);
    });

    detailsModal.addEventListener('keydown', function(event) {
      if (event.key !== 'Tab') return;

      const focusableElements = detailsModal.querySelectorAll(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (!firstElement || !lastElement) return;

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    });

    function handleCookieConsentHash() {
      if (window.location.hash === '#cookieConsentDetails') {
        openDetailsModal();
      }
    }

    window.addEventListener('hashchange', handleCookieConsentHash);
    handleCookieConsentHash();
  }


  function initPersonalDataPolicyModal() {
    const policyLink = document.getElementById('orderPersonalDataPolicyLink');
    const policyModal = document.getElementById('personalDataPolicy');
    const policyDialog = policyModal ? policyModal.querySelector('.cookie-consent-modal__dialog') : null;
    const policyContent = document.getElementById('personalDataPolicyContent');
    const closeButtons = policyModal ? policyModal.querySelectorAll('button.cookie-consent-modal__close[data-personal-data-policy-close]') : [];
    let previousFocus = null;
    let previousBodyOverflow = '';
    let policyDocumentLoaded = false;
    let policyDocumentLoading = false;

    if (!policyLink || !policyModal || !policyDialog || !policyContent) return;

    function showPolicyLoadError() {
      policyContent.replaceChildren();

      const message = document.createElement('p');
      message.setAttribute('role', 'status');
      message.textContent = 'Не удалось загрузить политику обработки персональных данных. Проверьте подключение и попробуйте ещё раз.';

      const retryButton = document.createElement('button');
      retryButton.className = 'btn btn-primary';
      retryButton.type = 'button';
      retryButton.textContent = 'Повторить загрузку';
      retryButton.addEventListener('click', loadPolicyDocument);

      policyContent.append(message, retryButton);
    }

    function loadPolicyDocument() {
      if (policyDocumentLoaded || policyDocumentLoading) return;

      if (!CONFIG.CATALOG_ENDPOINT) {
        showPolicyLoadError();
        return;
      }

      policyDocumentLoading = true;
      policyContent.textContent = 'Загружаем политику обработки персональных данных...';

      const callbackName = 'eHookahPolicy_' + createOrderRequestId();
      const requestScript = document.createElement('script');
      const url = new URL(CONFIG.CATALOG_ENDPOINT);
      let finished = false;
      let timeoutId = null;

      function cleanup() {
        if (finished) return;
        finished = true;

        if (timeoutId) window.clearTimeout(timeoutId);
        delete window[callbackName];
        requestScript.remove();
        policyDocumentLoading = false;
      }

      function fail(error) {
        cleanup();
        if (error) console.error('Не удалось загрузить политику обработки персональных данных из Google Apps Script:', error);
        showPolicyLoadError();
      }

      window[callbackName] = function(result) {
        if (finished) return;

        if (!result || result.success !== true ||
            typeof result.html !== 'string' ||
            !result.html.trim() ||
            result.html.length > 50000 ||
            !result.html.includes('id="personalDataPolicyModalTitle"')) {
          fail(new Error('Google Apps Script вернул некорректный текст политики обработки персональных данных.'));
          return;
        }

        // HTML документа формируется в исходном коде нашего Apps Script и не содержит пользовательского ввода.
        policyContent.innerHTML = result.html;
        policyDocumentLoaded = true;
        cleanup();
      };

      url.searchParams.set('action', 'personal_data_policy');
      url.searchParams.set('callback', callbackName);

      requestScript.onerror = function() {
        fail(new Error('Не удалось выполнить JSONP-запрос политики обработки персональных данных.'));
      };

      timeoutId = window.setTimeout(function() {
        fail(new Error('Превышено время ожидания политики обработки персональных данных.'));
      }, CONFIG.CONSENT_TIMEOUT_MS);

      requestScript.src = url.toString();
      document.head.appendChild(requestScript);
    }

    function openPolicyModal() {
      if (!policyModal.hidden) return;

      previousFocus = document.activeElement;
      previousBodyOverflow = document.body.style.overflow;
      policyModal.hidden = false;
      policyModal.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';

      loadPolicyDocument();

      const closeButton = policyModal.querySelector('button:not([disabled])');
      (closeButton || policyDialog).focus();
    }

    function closePolicyModal() {
      policyModal.hidden = true;
      policyModal.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = previousBodyOverflow;
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    }

    policyLink.addEventListener('click', function(event) {
      event.preventDefault();
      openPolicyModal();
    });

    closeButtons.forEach(function(button) {
      button.addEventListener('click', closePolicyModal);
    });

    policyModal.addEventListener('keydown', function(event) {
      if (event.key !== 'Tab') return;
      const focusableElements = policyModal.querySelectorAll(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];
      if (!firstElement || !lastElement) return;
      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    });
  }

  function initYear() {
    const yearElement = document.getElementById('year');
    if (yearElement) yearElement.textContent = new Date().getFullYear();
  }

})();