export function classify(pixels) {
  let light=0, green=0, blue=0, warmth=0, n=0;
  for (let i=0; i<pixels.length; i+=4) {
    const r=pixels[i], g=pixels[i+1], b=pixels[i+2];
    light+=.21*r+.72*g+.07*b;
    green+=g>r*1.09 && g>b*1.12 && g>48;
    blue+=b>r*1.15 && b>g*1.03 && b>115;
    warmth+=r-b;
    n++;
  }
  if(!n || light/n<8 || light/n>248) return null;
  return {kind:green/n>.18?"forest":blue/n>.27?"lake":warmth/n>20?"room":"hills",
    light:light/n<62?"night":warmth/n>27?"sunset":light/n<120?"dawn":"day"};
}
export function cityScene(city,hour) {
  const kind=/昆明|大理|杭州|武汉|青岛|厦门|三亚|海口|珠海|无锡/.test(city)?"lake":
    /重庆|贵阳|丽江|拉萨|桂林|黄山/.test(city)?"hills":
    /西双版纳|普洱|成都|福州/.test(city)?"forest":"city";
  const light=hour<6||hour>=20?"night":hour<9?"dawn":hour>=17?"sunset":"day";
  return {kind,light};
}
export const names={dian:"滇池西山",lake:"湖畔木屋",forest:"林间小径",hills:"云雾山谷",room:"阳光客厅",city:"城市天际线",
  dawn:"晨光田野",sunset:"落日余晖",night:"繁星夜空",urban:"蓝调街景",fog:"雾林",rain:"雨中街道",rainy:"雨夜灯影",snow:"霜雪窗景"};
export function choosePhoto(style,place,weather="clear"){
  if(style.kind==="room")return "room";
  if(weather==="snow")return "snow";
  if(weather==="rain")return style.light==="night"?"rainy":"rain";
  if(style.light==="night")return weather==="clear"&&style.kind!=="city"?"night":"urban";
  if(weather==="fog")return "fog";
  if(weather==="cloudy")return style.kind==="city"?"city":style.kind==="lake"?"lake":"fog";
  if(style.light==="dawn")return "dawn";
  if(style.light==="sunset")return "sunset";
  return place?.includes("昆明")&&style.kind==="lake"?"dian":style.kind;
}
