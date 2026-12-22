/* Landing copy in English (the design's language), Russian and Uzbek (Latin script).
   Russian comes from the earlier Birla landing; the Uzbek H1 is the founder's own wording. */

export type Lang = "en" | "ru" | "uz";

export const LANGS: [Lang, string][] = [
  ["en", "English"],
  ["ru", "Русский"],
  ["uz", "O‘zbekcha"],
];

export type Copy = {
  title: string;
  nav: { news: string; guide: string; support: string; more: string };
  language: string;
  menu: string;
  closeMenu: string;
  demo: string;
  video: string;
  chipTag: string;
  chip: string;
  h1: [string, string, string?];
  sub: string;
  storeLabel: string;
  analyse: string;
  storeError: string;
  cabinetAlt: string;
  problems: {
    title: string;
    profit: [string, string];
    stock: [string, string];
    reports: [string, string];
    competitors: [string, string];
  };
  start: { title: string; steps: [string, string][]; action: string };
  forecast: { title: string; views: Record<"forecast" | "advice", [string, string]>; chart: string; advice: string };
  faqTitle: string;
  faq: [string, string][];
  more: string;
  legal: [string, string];
  footer: { title: string; links: string[] }[];
};

export const COPY: Record<Lang, Copy> = {
  en: {
    title: "Birla — How much are your marketplace stores really earning?",
    nav: { news: "News", guide: "Seller Guide", support: "Support", more: "More" },
    language: "Language",
    menu: "Menu",
    closeMenu: "Close menu",
    demo: "Get a demo",
    video: "Sign in",
    chipTag: "Birla",
    chip: "3 free store reports",
    h1: ["Track sales and profit", "on Uzum Market"],
    sub: "Enter your store name or link. Find listings to improve, compare prices and get a 7-day action plan",
    storeLabel: "Store name or link",
    analyse: "Get a free analysis",
    storeError: "Enter your store name or link",
    cabinetAlt: "Sales and profit in Birla",
    problems: {
      title: "Sound familiar?",
      profit: ["Sales are up. What about profit?", "Revenue is easy to see. To find out what you kept, you still have to subtract product costs, fees and shipping"],
      stock: ["Your bestseller sells out", "You spot the empty shelf too late. While you wait for the next shipment, customers buy elsewhere"],
      reports: ["Every morning starts in Excel", "To see how yesterday went, you have to match orders, completed sales and returns by hand"],
      competitors: ["Competitors cut their prices", "You only notice when orders slow down. Just yesterday, your price was lower"],
    },
    start: {
      title: "How to get started with Birla",
      steps: [
        ["Sign in with Telegram", "Confirm your sign-in in the bot. Birla creates your account the first time you sign in"],
        ["Connect your Uzum store", "Enter your seller API key. Birla will load your orders, sales and marketplace fees"],
        ["Enter your product costs", "See how much you earned after product costs, fees and shipping"],
      ],
      action: "Sign in to Birla",
    },
    forecast: {
      title: "AI forecasts and recommendations",
      views: {
        forecast: ["Forecast", "Compare past order values with the forecast for the next 30 days. The shaded area shows the range of likely order values"],
        advice: ["AI advice", "See which products could sell out first and how much to reorder based on your current sales pace"],
      },
      chart: "30-day order forecast", advice: "AI advice for Sokin Home",
    },
    faqTitle: "Frequently asked questions",
    faq: [
      ["Can I try Birla without an API key?", "Yes. Paste your Uzum store link to get an estimate based on public data. To see your actual sales and payouts, connect your store with your seller API key."],
      ["What can Birla access with my API key?", "Birla reads orders, financial reports and product data. It encrypts your key before storing it and deletes it when you remove the connection."],
      ["When will my first report be ready?", "After you connect your store, the first import can take a few minutes to several hours. You can track its progress in Birla."],
      ["Why is my payout different from my profit?", "Uzum deducts fees and shipping from your sales. To see what you earned, enter your product costs. Birla also accounts for estimated tax."],
      ["How do I compare my figures with Uzum?", "Select the same store and dates in both reports. Use completed sales for the comparison, since some orders are cancelled or returned."],
      ["What can I use for free?", "You can analyse three Uzum stores per browser without signing in. Reopening a report is free. You can also try Birla free for 7 days with one Uzum store. No card required."],
      ["How many stores does the subscription cover?", "The monthly price includes up to three stores. From the fourth store onward, you pay an extra 50,000 sum per store each month."],
      ["Will I be charged when the trial ends?", "No. To keep using Birla, submit a payment request via Telegram. There are no automatic charges."],
    ],
    more: "Learn more",
    legal: [
      "Birla is an independent analytics service for Uzum Market sellers. Birla is not part of Uzum and does not act on its behalf; Uzum is a trademark of its owner. The service is currently in pilot mode, and its features and terms may change. How Birla handles data.",
      "Store estimates based on a link are built using publicly available Uzum storefront data and may differ significantly from actual sales, revenue, and inventory. They are an estimate, not a store report. Purchases and profit in your account are calculated using data Birla receives through your Uzum API key and the cost of goods that you enter yourself. Unknown costs are not treated as zero: until you enter a cost, the product’s profit is not shown as an exact figure. Fees and rates in the calculator are estimates and do not replace Uzum’s official terms. Payout and inventory forecasts are estimates, not promises. Birla does not provide financial, tax, or legal advice: decisions about pricing, purchasing, and advertising are up to you. The figures on this page are for demonstration purposes and do not relate to real stores.",
    ],
    footer: [
      { title: "Company", links: ["Telegram", "X (formerly Twitter)", "LinkedIn", "Press"] },
      { title: "Developers", links: ["TON Connect", "Mini Apps", "Bug Bounty"] },
      { title: "Resources", links: ["FAQ", "Careers", "Law Enforcement", "Privacy Policy", "Cookie Policy", "User Agreement", "Regulatory Updates", "Wallet Status"] },
    ],
  },

  ru: {
    title: "Birla — сколько ваши магазины на маркетплейсах зарабатывают на самом деле?",
    nav: { news: "Новости", guide: "Гид продавца", support: "Поддержка", more: "Ещё" },
    language: "Язык",
    menu: "Меню",
    closeMenu: "Закрыть меню",
    demo: "Посмотреть демо",
    video: "Войти",
    chipTag: "Birla",
    chip: "3 бесплатных анализа",
    h1: ["Сколько вы", "зарабатываете", "на Uzum Market?"],
    sub: "Введите название или ссылку на магазин. Узнайте, какие карточки улучшить, сравните цены и получите план на 7 дней",
    storeLabel: "Название или ссылка",
    analyse: "Бесплатный анализ",
    storeError: "Введите название или ссылку",
    cabinetAlt: "Страница «Продажи и прибыль» в кабинете Birla",
    problems: {
      title: "Знакомая ситуация?",
      profit: ["Продажи растут, а прибыль?", "Выручку видно сразу. Чтобы понять, сколько осталось, нужно вычесть себестоимость, комиссию и логистику"],
      stock: ["Хит продаж закончился", "Поставку запланировали слишком поздно. Пока едет новая партия, покупатели заказывают у других"],
      reports: ["Каждое утро начинается с Excel", "Чтобы узнать, как прошёл вчерашний день, приходится вручную сводить заказы, выкупы и возвраты"],
      competitors: ["Конкуренты снизили цены", "Заказов стало меньше. Вы открываете десятки карточек на Uzum, чтобы узнать, у кого теперь дешевле"],
    },
    start: {
      title: "Как начать работу с Birla",
      steps: [
        ["Войдите через Telegram", "Подтвердите вход в боте. При первом входе Birla создаст аккаунт автоматически"],
        ["Подключите магазин Uzum", "Введите API-ключ продавца. Birla загрузит заказы, выкупы и удержания маркетплейса"],
        ["Укажите себестоимость", "В отчёте вы увидите, сколько заработали после вычета себестоимости, комиссий и логистики"],
      ],
      action: "Войти в Birla",
    },
    forecast: {
      title: "ИИ-прогнозы и рекомендации",
      views: {
        forecast: ["Прогноз", "Сравните сумму прошлых заказов с прогнозом на 30 дней. Затенённая область показывает, в каких пределах может меняться сумма заказов"],
        advice: ["Советы ИИ", "Узнайте, какие товары закончатся первыми и сколько заказать, чтобы запаса хватило на месяц при текущем темпе продаж"],
      },
      chart: "Прогноз заказов на 30 дней", advice: "Советы ИИ для Sokin Home",
    },
    faqTitle: "Частые вопросы",
    faq: [
      ["Можно попробовать Birla без API-ключа?", "Да. Вставьте ссылку на витрину Uzum, чтобы получить оценку по открытым данным. Для отчёта по фактическим продажам и выплатам подключите магазин с помощью API-ключа продавца."],
      ["К каким данным получит доступ Birla?", "Birla читает заказы, финансовые отчёты и данные о товарах. Перед сохранением Birla шифрует ключ и удаляет его вместе с подключением."],
      ["Когда появится первый отчёт?", "После подключения магазина первая загрузка может занять от нескольких минут до нескольких часов. За ходом загрузки можно следить в кабинете Birla."],
      ["Почему выплата от Uzum отличается от прибыли?", "Uzum уже вычел из выручки комиссию и логистику. Чтобы увидеть прибыль, укажите себестоимость товаров. Birla вычтет её из выплаты и учтёт расчётный налог."],
      ["Как сверить продажи с кабинетом Uzum?", "В обоих отчётах выберите один и тот же магазин и период. Сравнивайте выкупленные товары. Часть заказов покупатели отменяют или возвращают."],
      ["Что доступно бесплатно?", "В одном браузере можно бесплатно проверить три магазина Uzum без входа. Сохранённые отчёты открываются бесплатно. Ещё можно подключить один магазин Uzum и бесплатно пользоваться Birla 7 дней без привязки карты."],
      ["Сколько магазинов входит в подписку?", "По одной подписке можно подключить до трёх магазинов без доплаты. Начиная с четвёртого, каждый дополнительный магазин стоит 50 000 сум в месяц."],
      ["Спишутся ли деньги после пробного периода?", "Birla не списывает деньги автоматически. Чтобы продолжить пользоваться Birla, отправьте заявку на оплату через Telegram."],
    ],
    more: "Подробнее",
    legal: [
      "Birla — независимый сервис аналитики для продавцов Uzum Market. Birla не является частью Uzum и не действует от его имени; Uzum — товарный знак его правообладателя. Сервис работает в режиме пилота, функции и условия могут меняться. Как Birla работает с данными.",
      "Оценка магазина по ссылке строится на публичных данных витрины Uzum и может заметно отличаться от фактических продаж, выручки и остатков. Это ориентир, а не отчётность магазина. Выкупы и прибыль в кабинете считаются по данным, которые Birla получает по вашему API-ключу Uzum, и по себестоимости, которую вы указываете сами. Неизвестная себестоимость не считается нулём: пока она не указана, прибыль по товару не показывается как точная. Комиссии и тарифы в калькуляторе расчётные и не заменяют официальные условия Uzum. Прогнозы выплат и остатков — оценка, а не обещание. Birla не даёт финансовых, налоговых или юридических консультаций: решения о ценах, закупках и рекламе остаются за вами. Цифры на этой странице демонстрационные и не относятся к реальным магазинам.",
    ],
    footer: [
      { title: "Компания", links: ["Telegram", "X (бывший Twitter)", "LinkedIn", "Пресса"] },
      { title: "Разработчикам", links: ["TON Connect", "Mini Apps", "Bug Bounty"] },
      { title: "Ресурсы", links: ["Вопросы", "Вакансии", "Для правоохранительных органов", "Политика конфиденциальности", "Политика cookie", "Пользовательское соглашение", "Новости регулирования", "Статус кошелька"] },
    ],
  },

  uz: {
    title: "Birla — marketpleyslardagi do‘koningiz aslida qancha daromad topadi?",
    nav: { news: "Yangiliklar", guide: "Sotuvchi qo‘llanmasi", support: "Yordam", more: "Yana" },
    language: "Til",
    menu: "Menyu",
    closeMenu: "Menyuni yopish",
    demo: "Demoni ko‘rish",
    video: "Kirish",
    chipTag: "Birla",
    chip: "3 ta bepul tahlil",
    h1: ["Uzum Market", "do‘koningiz qancha", "foyda keltiryapti?"],
    sub: "Do‘kon nomi yoki havolasini kiriting. Qaysi kartochkalarni yaxshilashni bilib oling, narxlarni solishtiring va 7 kunlik reja oling",
    storeLabel: "Nomi yoki havola",
    analyse: "Bepul tahlil",
    storeError: "Do‘kon nomi yoki havolasini kiriting",
    cabinetAlt: "Birla kabinetidagi «Sotuvlar va foyda» sahifasi",
    problems: {
      title: "Tanish holatmi?",
      profit: ["Sotuvlar oshdi, foyda-chi?", "Tushum darrov ko‘rinadi. Qancha foyda qolganini bilish uchun tannarx, komissiya va logistika xarajatlarini ayirish kerak"],
      stock: ["Eng xaridorgir mahsulot tugadi", "Qoldiqni tekshirganingizda mahsulot allaqachon tugagan. Yangi partiya kelguncha xaridorlar boshqalardan buyurtma beradi"],
      reports: ["Har tong Excel bilan boshlanadi", "Kechagi natijalarni bilish uchun buyurtmalar, sotilgan va qaytarilgan mahsulotlar haqidagi ma’lumotlarni qo‘lda jamlaysiz"],
      competitors: ["Raqobatchilar narxni tushirdi", "Buni buyurtmalar kamaygandagina sezasiz. Kechagina mahsulotingiz arzonroq edi"],
    },
    start: {
      title: "Birla bilan ishni qanday boshlash mumkin?",
      steps: [
        ["Telegram orqali kiring", "Botda kirishni tasdiqlang. Birinchi marta kirganingizda Birla avtomatik hisob yaratadi"],
        ["Uzum do‘konini ulang", "Sotuvchining API kalitini kiriting. Birla buyurtmalar, sotuvlar va Uzum ushlab qolgan summalarni yuklaydi"],
        ["Tannarxni kiriting", "Hisobotda tannarx, komissiya va logistika xarajatlaridan keyin qancha foyda qolganini ko‘rasiz"],
      ],
      action: "Birla’ga kirish",
    },
    forecast: {
      title: "Sun’iy intellekt prognozlari va tavsiyalari",
      views: {
        forecast: ["Prognoz", "Avvalgi buyurtmalar summasini 30 kunlik prognoz bilan solishtiring. Soyali maydon buyurtmalar summasi qaysi oraliqda o‘zgarishi mumkinligini ko‘rsatadi"],
        advice: ["AI tavsiyalari", "Qaysi tovarlar avval tugashini va hozirgi savdo sur’atida bir oyga yetishi uchun qancha buyurtma berish kerakligini bilib oling"],
      },
      chart: "30 kunlik buyurtmalar prognozi", advice: "Sokin Home uchun tavsiyalar",
    },
    faqTitle: "Ko‘p beriladigan savollar",
    faq: [
      ["Birla’ni API kalitisiz sinab ko‘rsam bo‘ladimi?", "Ha. Uzum do‘koningiz havolasini kiriting. Birla ochiq ma’lumotlar asosida taxminiy natijani ko‘rsatadi. Haqiqiy sotuvlar va to‘lovlarni ko‘rish uchun do‘konni sotuvchining API kaliti orqali ulang."],
      ["Birla qaysi ma’lumotlarni o‘qiydi?", "Birla buyurtmalar, moliyaviy hisobotlar va tovarlar haqidagi ma’lumotlarni o‘qiydi. Kalit saqlashdan oldin shifrlanadi va ulanish bilan birga o‘chiriladi."],
      ["Birinchi hisobot qachon tayyor bo‘ladi?", "Do‘konni ulaganingizdan so‘ng dastlabki yuklash bir necha daqiqadan bir necha soatgacha davom etishi mumkin. Jarayonni Birla kabinetida kuzatishingiz mumkin."],
      ["Nega Uzum to‘lovi foydadan farq qiladi?", "Uzum tushumdan komissiya va logistika xarajatlarini ushlab qoladi. Foydani ko‘rish uchun tovarlar tannarxini kiriting. Birla to‘lovdan tannarx va taxminiy soliqni ayiradi."],
      ["Sotuvlarni Uzum kabineti bilan qanday solishtiraman?", "Ikkala hisobotda ham bir xil do‘kon va davrni tanlang. Xaridorlar ayrim buyurtmalarni bekor qiladi yoki qaytaradi, shuning uchun sotib olingan tovarlarni solishtiring."],
      ["Nimalardan bepul foydalanish mumkin?", "Bir brauzerda tizimga kirmasdan uchta Uzum do‘konini bepul tahlil qilishingiz mumkin. Hisobotlarni qayta ochish bepul. Shuningdek, bitta Uzum do‘konini ulab, Birla’dan 7 kun bepul foydalanishingiz mumkin. Bank kartasi kerak emas."],
      ["Obuna narxiga nechta do‘kon kiradi?", "Obuna narxiga uchtagacha do‘kon kiradi. To‘rtinchi do‘kondan boshlab har bir qo‘shimcha do‘kon uchun oyiga 50 000 so‘m to‘laysiz."],
      ["Sinov muddati tugagach, pul avtomatik yechiladimi?", "Yo‘q. Birla’dan foydalanishni davom ettirish uchun Telegram orqali to‘lov so‘rovini yuboring."],
    ],
    more: "Batafsil",
    legal: [
      "Birla — Uzum Market sotuvchilari uchun mustaqil tahlil xizmati. Birla Uzum tarkibiga kirmaydi va uning nomidan ish yuritmaydi; Uzum — o‘z egasining tovar belgisi. Xizmat pilot rejimida ishlamoqda, imkoniyatlar va shartlar o‘zgarishi mumkin. Birla ma’lumotlar bilan qanday ishlaydi.",
      "Havola orqali do‘kon bahosi Uzum vitrinasidagi ochiq ma’lumotlar asosida tuziladi va haqiqiy savdo, tushum va qoldiqlardan sezilarli farq qilishi mumkin. Bu — taxminiy ko‘rsatkich, do‘kon hisoboti emas. Kabinetdagi xaridlar va foyda Birla Uzum API-kalitingiz orqali oladigan ma’lumotlar hamda o‘zingiz kiritgan tannarx asosida hisoblanadi. Noma’lum tannarx nol deb hisoblanmaydi: u kiritilmaguncha tovar foydasi aniq raqam sifatida ko‘rsatilmaydi. Kalkulyatordagi komissiya va tariflar taxminiy bo‘lib, Uzumning rasmiy shartlari o‘rnini bosmaydi. To‘lovlar va qoldiqlar prognozi — va’da emas, taxmin. Birla moliyaviy, soliq yoki yuridik maslahat bermaydi: narx, xarid va reklama bo‘yicha qarorlarni o‘zingiz qabul qilasiz. Ushbu sahifadagi raqamlar namunaviy bo‘lib, haqiqiy do‘konlarga tegishli emas.",
    ],
    footer: [
      { title: "Kompaniya", links: ["Telegram", "X (avvalgi Twitter)", "LinkedIn", "Matbuot"] },
      { title: "Dasturchilar uchun", links: ["TON Connect", "Mini Apps", "Bug Bounty"] },
      { title: "Resurslar", links: ["Savollar", "Vakansiyalar", "Huquqni muhofaza qilish organlari uchun", "Maxfiylik siyosati", "Cookie siyosati", "Foydalanuvchi shartnomasi", "Me’yoriy yangiliklar", "Hamyon holati"] },
    ],
  },
};

const STORAGE_KEY = "birla.landing.lang";

function supported(code: string | null): code is Lang {
  return code === "en" || code === "ru" || code === "uz";
}

export function initialLang(): Lang {
  const requested = new URLSearchParams(location.search).get("lang");
  if (supported(requested)) return requested;
  try {
    for (const key of ["birla.language", STORAGE_KEY]) {
      const saved = localStorage.getItem(key);
      if (supported(saved)) return saved;
    }
  } catch { /* Storage can be blocked in private browsing. */ }
  for (const tag of navigator.languages ?? [navigator.language]) {
    const code = tag.split("-")[0].toLowerCase();
    if (supported(code)) return code;
  }
  return "en";
}

export function saveLang(lang: Lang) {
  try {
    localStorage.setItem("birla.language", lang);
    localStorage.setItem(STORAGE_KEY, lang);
  } catch { /* The URL still carries the choice through reload and sign-in. */ }
}
