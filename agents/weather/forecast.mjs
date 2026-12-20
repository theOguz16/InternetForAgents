// 1. Şehir adını ülke içinde ara.
async function findCity(city, country, request) {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.search = new URLSearchParams({ name: city, countryCode: country, count: '10', language: 'tr' });
  const { results = [] } = await request(url);
  const place = results.find(p => p.country_code === country &&
    p.name.localeCompare(city, 'tr', { sensitivity: 'base' }) === 0);
  if (!place || !Number.isFinite(place.latitude) || !Number.isFinite(place.longitude))
    throw Error('city_not_found');
  return place;
}

// 2. Koordinatlara göre yerel takvim günlerini al.
async function dailyForecast(place, days, includeWind, request) {
  const fields = ['temperature_2m_min', 'temperature_2m_max'];
  if (includeWind) fields.push('wind_speed_10m_max');
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: place.latitude, longitude: place.longitude, timezone: 'auto',
    forecast_days: days, daily: fields.join(',')
  });
  const { daily } = await request(url);
  if (!Array.isArray(daily?.time) || daily.time.length !== days) throw Error('missing_forecast');
  return daily.time.map((date, i) => {
    if (!fields.every(key => Number.isFinite(daily[key]?.[i]))) throw Error('missing_measurement');
    return { date, minC: daily.temperature_2m_min[i], maxC: daily.temperature_2m_max[i],
      ...(includeWind && { windKmh: daily.wind_speed_10m_max[i] }) };
  });
}

// 3. Bu fonksiyon HTTP sunucusu veya agent olmadan da çalışır.
export async function forecast({ city, country = 'TR', days = 1, includeWind = false }, http = fetch) {
  if (typeof city !== 'string' || city.trim().length < 2 || city.length > 100 ||
      typeof country !== 'string' || !/^[a-z]{2}$/i.test(country) ||
      !Number.isInteger(days) || days < 1 || days > 7 || typeof includeWind !== 'boolean')
    throw Error('invalid_weather_input');
  const signal = AbortSignal.timeout(15000);
  async function request(url) {
    const response = await http(url, { signal, redirect: 'error' });
    if (!response.ok) throw Error('weather_unavailable');
    return response.json();
  }
  const place = await findCity(city.trim(), country.toUpperCase(), request);
  const daily = await dailyForecast(place, days, includeWind, request);
  const lines = daily.map(d => d.date + ' · ' + d.minC + ' / ' + d.maxC + ' °C' +
    (includeWind ? ' · En yüksek rüzgâr ' + d.windKmh + ' km/sa' : ''));
  return { city: place.name, country: place.country_code, daily, source: 'https://open-meteo.com/',
    text: [place.name, ...lines].join('\n') };
}
