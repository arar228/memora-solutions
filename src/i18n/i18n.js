import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

// Russian locale files
import ruCommon from '../locales/ru/common.json';
import ruHome from '../locales/ru/home.json';
import ruProducts from '../locales/ru/products.json';
import ruKanban from '../locales/ru/kanban.json';
import ruAdmin from '../locales/ru/admin.json';
import ruPomodoro from '../locales/ru/pomodoro.json';

// English locale files
import enCommon from '../locales/en/common.json';
import enHome from '../locales/en/home.json';
import enProducts from '../locales/en/products.json';
import enKanban from '../locales/en/kanban.json';
import enAdmin from '../locales/en/admin.json';
import enPomodoro from '../locales/en/pomodoro.json';

function readSavedLanguage() {
  try {
    return localStorage.getItem('memora-lang') === 'en' ? 'en' : 'ru';
  } catch {
    return 'ru';
  }
}

const savedLang = readSavedLanguage();
document.documentElement.lang = savedLang;

i18n.use(initReactI18next).init({
  resources: {
    ru: {
      translation: {
        ...ruCommon,
        home: ruHome,
        products: ruProducts,
        kanban: ruKanban,
        ...(import.meta.env.DEV && { admin: ruAdmin }),
        pomodoro: ruPomodoro,
      },
    },
    en: {
      translation: {
        ...enCommon,
        home: enHome,
        products: enProducts,
        kanban: enKanban,
        ...(import.meta.env.DEV && { admin: enAdmin }),
        pomodoro: enPomodoro,
      },
    },
  },
  lng: savedLang,
  fallbackLng: 'ru',
  interpolation: { escapeValue: false },
});

i18n.on('languageChanged', (lng) => {
  try {
    localStorage.setItem('memora-lang', lng);
  } catch {
    // Private browsing and strict privacy settings may disable web storage.
  }
  document.documentElement.lang = lng;
});

export default i18n;
