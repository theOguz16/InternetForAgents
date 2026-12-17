import { IfaClient } from '../../packages/sdk/index.js';

const [city = 'Ankara', country = 'TR', days = '3'] = process.argv.slice(2);
const ifa = new IfaClient();
const result = await ifa.run('weather', { city, country, days: Number(days), includeWind: true });
console.log(result.weather.city, result.weather.source);
console.table(result.weather.daily);
