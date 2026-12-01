import type { Language } from '../i18n/translate';

const options: Intl.DateTimeFormatOptions = {
  timeZone: 'America/Belize',
  hour: 'numeric',
  minute: '2-digit',
};

const formatters = {
  en: new Intl.DateTimeFormat('en-US', options),
  es: new Intl.DateTimeFormat('es', options),
};

export function formatBelizeArrivalTime(arrival: Date, language: Language): string {
  return formatters[language].format(arrival);
}
