// Used both by the build for link previews and by React on client navigation.
export const ROUTE_META = {
  '/': ['Разработка цифровых продуктов | Memora Solutions', 'Проектируем интерфейсы, разрабатываем сервисы и доводим цифровые продукты до стабильного релиза.'],
  '/products': ['Продукты Memora Solutions', 'Цифровые инструменты Memora Solutions для внимания, планирования, путешествий и повседневных задач.'],
  '/travel-radar': ['Радар путешествий | Memora Solutions', 'Актуальные предложения на билеты и туры, фильтры маршрутов и персональные уведомления в Telegram.'],
  '/wallet': ['Memora Wallet Manager', 'Telegram-инструмент для учёта расходов, бюджетов, валют и регулярных финансовых отчётов.'],
  '/bday-bot': ['Memora BDayBot', 'Telegram-помощник для дней рождения, контактов, напоминаний и персональных поздравлений.'],
  '/kanban': ['Задать вопрос | Memora Solutions', 'Прямой канал связи с командой Memora Solutions и открытая доска текущих задач.'],
  '/pomodoro': ['Memora Pomodoro', 'Таймер фокуса с анимированными сценами, статистикой и режимом оверлея.'],
  '/attention-lab': ['Лаборатория внимания | Memora Solutions', 'Интерактивная демонстрация управления вниманием пользователя с помощью грамотного дизайна.'],
  '/privacy': ['Политика обработки данных | Memora Solutions', 'Какие данные обрабатывает Memora Solutions, для каких целей и как управлять своими данными.'],
};

const ENGLISH = {
  '/': ['Digital product development | Memora Solutions', 'We design interfaces, build digital services and support product launches.'],
  '/products': ['Memora Solutions products', 'Explore Memora tools for focus, planning, travel and everyday tasks.'],
  '/travel-radar': ['Travel Radar | Memora Solutions', 'Browse current flight and tour deals, filter by route and receive personal alerts in Telegram.'],
  '/wallet': ['Memora Wallet Manager', 'Track expenses, budgets and currencies in Telegram and review regular spending reports.'],
  '/bday-bot': ['Memora BDayBot', 'Manage birthdays, reminders and personalized greetings in Telegram.'],
  '/kanban': ['Ask a question | Memora Solutions', 'Contact the Memora Solutions team or browse our project board.'],
  '/pomodoro': ['Memora Pomodoro', 'A focus timer with animated scenes, statistics and an overlay mode.'],
  '/attention-lab': ['Attention Lab | Memora Solutions', 'Explore how motion and interaction guide attention through a digital experience.'],
  '/privacy': ['Data processing policy | Memora Solutions', 'Learn what data Memora Solutions processes, how it is used and how to manage it.'],
};

export function pageMetadata(pathname, language = 'ru') {
  let path = pathname.replace(/\/+$/, '') || '/';
  if (['/travel-radar-3', '/travel-radar-4', '/travel-radar-v2'].includes(path)
    || path.startsWith('/travel-radar-v2/')) path = '/travel-radar';
  if (path === '/creator' || path === '/internal') path = '/';
  const en = language === 'en';
  const meta = (en ? ENGLISH : ROUTE_META)[path];
  const missing = en
    ? ['Page not found | Memora Solutions', 'Explore our products and services.']
    : ['Страница не найдена | Memora Solutions', 'Перейдите к продуктам и сервисам Memora Solutions.'];
  const [title, description] = meta || missing;
  return { title, description, canonicalUrl: 'https://memorasolutions.ru' + path, indexed: Boolean(meta) };
}
