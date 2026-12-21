export function physicalRanges(value,quantity,fail) {
  if(value===undefined||value===null)return '[]';
  if(!Array.isArray(value)||value.length>50)fail(400,'Numeración no válida');
  const ranges=value.filter(r=>String(r?.from??'').trim()||String(r?.to??'').trim()).map(r=>{
    const from=String(r.from??'').trim(),to=String(r.to??'').trim();
    if(!/^\d{1,12}$/.test(from)||!/^\d{1,12}$/.test(to)||Number(to)<Number(from))fail(400,'Revisa los números inicial y final de cada tramo');
    return {from,to};
  });
  const sorted=[...ranges].sort((a,b)=>Number(a.from)-Number(b.from));
  if(sorted.some((r,i)=>i>0&&Number(r.from)<=Number(sorted[i-1].to)))fail(400,'Hay tramos de numeración repetidos o superpuestos');
  if(ranges.length&&ranges.reduce((n,r)=>n+Number(r.to)-Number(r.from)+1,0)!==quantity)fail(400,'La numeración debe coincidir con la cantidad de entradas registrada');
  return JSON.stringify(ranges);
}
