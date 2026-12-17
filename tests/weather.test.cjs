const {test}=require('node:test');
const assert=require('node:assert/strict');
const {validResult,profiles}=require('../dist/services/shared/contracts.js');
const {preparePublished}=require('../dist/services/personal/application/published.js');
test('Weather resolves coordinates, preserves zeroes and omits wind unless requested',async()=>{
  const {forecast}=await import('../examples/weather-agent/forecast.mjs');
  const fixture=async url=>{
    if(url.hostname.startsWith('geocoding')){
      assert.equal(url.searchParams.get('countryCode'),'TR');
      return Response.json({results:[{name:'Ankara',country_code:'TR',latitude:39.92,longitude:32.85}]});
    }
    assert.equal(url.searchParams.get('latitude'),'39.92');
    return Response.json({daily:{time:['2026-12-16'],temperature_2m_min:[-3],temperature_2m_max:[0],wind_speed_10m_max:[0]}});
  };
  for(const includeWind of [true,false]){
    const output=await forecast({city:'Ankara',includeWind},fixture);
    assert.equal(output.daily[0].windKmh,includeWind?0:undefined);
    assert.ok(validResult(profiles.weather,{profile:profiles.weather,mode:'external',output}));
  }
  await assert.rejects(forecast({city:'Ankara',days:8},fixture),/invalid_weather_input/);
  await assert.rejects(forecast({city:'Ankara'},async()=>Response.json({})),/city_not_found/);
  const plan=preparePublished(require('../examples/workflows/weather.json'));
  assert.equal(plan.validate({city:'Ankara'}),undefined);
  assert.equal(plan.validate({city:'Ankara',days:'3'}),'invalid_field:days');
});
