'use strict';
// Transacciones simuladas con documentos ficticios. No carga SDK, navegador ni red.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
function extract(name) { const m = new RegExp(`^( {2,4})(?:async )?function ${name}\\(`,'m').exec(source); assert(m,name);return source.slice(m.index,source.indexOf('\n'+m[1]+'}',m.index)+m[1].length+2); }
const context=vm.createContext({appData:{},getCasaCashRecords:data=>data.casaGastos||[],STORAGE_KEY:'synthetic',cleanText:v=>String(v??'').trim(),isPlainObject:v=>v!==null&&typeof v==='object'&&!Array.isArray(v),
 roundMoney:v=>Math.round((v+Number.EPSILON)*100)/100,sumMoney:(a,fn)=>Math.round(a.reduce((s,x)=>s+fn(x),0)*100)/100,
 nowIso:()=> '2026-12-09T12:00:00.000Z',isCloudDeletedRecord:r=>!!r._deleted,ingresoFinancieroNeto:r=>r.ventaBruta-r.costo,
 bancoFechaValida:v=>/^\d{4}-\d{2}-\d{2}$/.test(v),isWorkPeriodClosed:()=>false,getCanonicalBankId:v=>v,
 canCurrentRole:()=>true,sanitizeFirestoreDocId:v=>v,stripUndefinedForFirestore:clone,FIRESTORE_WORKSPACE_ID_PLACEHOLDER:'test',FIRESTORE_METADATA_SYSTEM_ID:'system',FIRESTORE_IMPORT_BATCH_LIMIT:450,
 getFirestoreTimestampValue:()=> 'stamp',simpleHashText:v=>require('node:crypto').createHash('sha256').update(v).digest('hex'),bankConsolidationSignature:JSON.stringify,
 validatePrestamosFinancieros:()=>[],validateBancoTransition:()=>'',localStorage:{setItem:()=>{}},
 parseMoney:Number,normalizeBankType:v=>v||'',toDateInputValue:v=>v,todayInputValue:()=> '2026-12-09',isCasaCreditPaymentMethod:()=>false,
 normalizeCasaCreditStatus:v=>v,findAutoPagoCompraContado:(id,records)=>records.find(r=>r.compraProveedorId===id&&r.autoGenerado),
 getBankAccountDisplayName:id=>context.appData.cuentasBancos.find(b=>b.id===id)?.nombre||id,
 financieroMoney:(n,c)=>c+' '+n.toFixed(2),parseFinanciamientoPool:()=>null,
 xlsxText:value=>({type:'string',value}),xlsxMoney:value=>({type:'number',value}),xlsxCurrency:value=>({type:'number',value}),xlsxNumber:value=>({type:'number',value}),xlsxDate:value=>({type:'string',value})
});
for(const name of ['isFondosCompartidos','isRepartoSimple','fondosOperacionKey','bancoCentavos','bancoAbonos','getAbonosFondosOperaciones','getFondosOperaciones','getFondosPartes','getFuenteFinanciera','getFondosAplicacionesSnapshot','fondosReservaKey','getFuenteFinancieraFondos','validateFuenteFinancieraTransition','parseFondosSeleccion','fondosSeleccion','buildFondosCompartidos','validateFondosCompartidos','validateRepartoSimple','buildRepartoSimple','getCuentaPrincipalPropios','validatePropiosPrincipal','buildPropiosPrincipalInicio','principalRecordMovimientos','updatePrincipalMovimientos','getCuentaPrincipalSaldo','buildAbonoBancoFondos','validateAbonoBancoFondos','normalizeFinanciamientoPago','fondosOperationSignature','preparePrincipalCloudLedger','commitPrincipalStandaloneEntries','commitFondosCompartidosEntries','remapFinanciamientoConversion','getFondosAuditParts','fondosExcelCells','validateFundingReplacement','repartoSimpleBankFields','fondosControlFields','validateFinanciamientoPago','getFinanciamientoMontoMoneda']) vm.runInContext(extract(name),context);
const run=code=>vm.runInContext(code,context);
function fixture(){return {cuentasBancos:[{id:'main',nombre:'BAC C$ Débito KLM',activo:true},{id:'fin',nombre:'Otra cuenta',activo:true},{id:'card',nombre:'Tarjeta',activo:true}],cobros:[],pagosProveedores:[],comprasProveedores:[],gastos:[],casaGastos:[],prestamosFinancieros:[{id:'loan',activo:true,moneda:'NIO',fechaDesembolso:'2026-12-01',netoRecibido:12000,abonos:[],revisionFinanciamiento:0}],ingresosFinancieros:[],tiposCambioFinancieros:[]};}
function fakeFirestore(){
 const docs=new Map(), writesLog=[];
 const merge=(before,after)=>{const next=clone(before||{});for(const [k,v]of Object.entries(after)){next[k]=v&&typeof v==='object'&&!Array.isArray(v)?merge(next[k],v):clone(v);}return next;};
 const api={doc:(_, ...args)=>({path:args.join('/'),parent:{id:args.at(-2)}}),runTransaction:async(_,fn)=>{
  let writing=false;const writes=[];
  const result=await fn({get:async ref=>{assert.equal(writing,false,'Lecturas antes de escrituras');const r=docs.get(ref.path);return {exists:()=>!!r,data:()=>clone(r)};},set:(ref,payload,options)=>{writing=true;writes.push([ref.path,clone(payload),options]);}});
  for(const [key,value,options]of writes){
   const previous=docs.get(key)||{};
   docs.set(key,options?.mergeFields?{...previous,...value}:options?.merge?merge(previous,value):value);
   writesLog.push({key,options});
  }
  return result;
 }};return {docs,api,writesLog};
}
let cloud;
const doc=(collection,id)=>`workspaces/test/${collection}/${id}`;
const principalPath='workspaces/test/catalogos/cuentasBancos/items/main';
function init(amount=10000){context.amount=amount;run('appData.cuentasBancos[0].propiosPrincipal=buildPropiosPrincipalInicio(amount)');cloud.docs.set(principalPath,clone(context.appData.cuentasBancos[0]));context.appData.prestamosFinancieros[0].cuentaBancoId='fin';cloud.docs.set(doc('prestamosFinancieros','loan'),clone(context.appData.prestamosFinancieros[0]));}
function entry(collection,payload,extra={}){return {write:{ref:cloud.api.doc({},'workspaces','test',collection,payload.id),payload,change:{operation:'crear'},...extra},changes:[]};}
async function shared(entries){context.entries=entries;return run('commitFondosCompartidosEntries(entries,cloudContext)');}
async function receipts(entries){context.entries=entries;return run('commitPrincipalStandaloneEntries(entries,cloudContext)');}
function plan(amount=20000,own=8000){context.amount=amount;context.own=own;return run("buildRepartoSimple(amount,'2026-12-09',fondosSeleccion('cuenta','fin','NIO'),[{cuentaBancoId:'main',modo:'parcial',monto:own}])");}
let count=0;
async function test(name,fn){context.appData=fixture();cloud=fakeFirestore();context.cloudContext={db:{},fs:cloud.api,user:{email:'synthetic@example.invalid'}};await fn();count++;console.log('OK',name);}

const operational=()=>({usaFinanciero:false,origen:'propios',prestamoId:'',montoPrestamo:0,moneda:'NIO'});
const payment=(id='p')=>({id,cuentaBancoId:'main',montoPagado:20000,fechaPago:'2026-12-09',activo:true,financiamiento:operational()});
(async()=>{
await test('Compra anterior al ajuste no cambia saldo local ni compartido aunque no alcance',async()=>{
 init(0);const p=payment();context.appData.pagosProveedores=[p];
 assert.equal(run('getCuentaPrincipalSaldo().saldo'),0);
 const before=clone(cloud.docs.get(principalPath));await shared([entry('pagosProveedores',p)]);
 assert.deepEqual(cloud.docs.get(principalPath),before);assert.equal(run('getCuentaPrincipalSaldo().saldo'),0);
 assert(!cloud.writesLog.some(x=>x.key===principalPath));
});
await test('Sin inicializar la principal también registra sin consumir fuentes',async()=>{
 const p=payment();context.appData.pagosProveedores=[p];await shared([entry('pagosProveedores',p)]);
 assert(!cloud.docs.has(principalPath));assert.equal(cloud.docs.get(doc('pagosProveedores','p')).cuentaBancoId,'main');
});
await test('Saldo negativo ajeno no bloquea un pago que no afecta fondos',async()=>{
 init(0);const bank=cloud.docs.get(principalPath);bank.propiosPrincipal.movimientos=[{clave:'gastos:otro-equipo',monto:-10}];
 const before=clone(bank);await shared([entry('pagosProveedores',payment())]);assert.deepEqual(cloud.docs.get(principalPath),before);
});
await test('Marca operativa entra al guardado transaccional con control de revisión',async()=>{
 context.f=operational();assert.equal(run('fondosControlFields({financiamiento:f}).fondosControlado'),true);
 assert.equal(run('fondosControlFields({financiamientoContado:f}).fondosControlado'),true);
});
await test('Cambiar pago mixto libera préstamo y principal y reemplaza mapa anidado',async()=>{
 init();const p={...payment(),financiamiento:plan()};context.appData.pagosProveedores=[p];await shared([entry('pagosProveedores',p)]);
 assert.equal(run('getCuentaPrincipalSaldo().saldo'),2000);
 const next={...context.appData.pagosProveedores[0],financiamiento:operational()};context.appData.pagosProveedores=[next];
 assert.equal(run('getCuentaPrincipalSaldo().saldo'),10000);
 await shared([entry('pagosProveedores',next)]);
 assert.equal(cloud.docs.get(doc('prestamosFinancieros','loan')).fondosAplicaciones.length,0);
 assert.equal(cloud.docs.get(principalPath).propiosPrincipal.movimientos.length,0);
 assert.deepEqual(cloud.docs.get(doc('pagosProveedores','p')).financiamiento,operational());
 assert(cloud.writesLog.some(x=>x.key===doc('pagosProveedores','p')&&x.options.mergeFields?.includes('financiamiento')));
 const before=clone(cloud.docs.get(principalPath));await shared([entry('pagosProveedores',next)]);
 assert.deepEqual(cloud.docs.get(principalPath),before);
});
await test('Cambiar pago financiado por ingreso libera únicamente su reserva',async()=>{
 init();const source={id:'income',cuentaBancoId:'fin',moneda:'NIO',fecha:'2026-12-01',activo:true,ventaBruta:30000,costo:0,fondosAplicaciones:[]};
 context.appData.ingresosFinancieros=[source];cloud.docs.set(doc('ingresosFinancieros','income'),clone(source));
 context.appData.prestamosFinancieros=[];
 const funding=plan(20000,0);assert.equal(funding.error,undefined);
 const p={...payment(),financiamiento:funding};context.appData.pagosProveedores=[p];await shared([entry('pagosProveedores',p)]);
 const next={...context.appData.pagosProveedores[0],financiamiento:operational()};context.appData.pagosProveedores=[next];await shared([entry('pagosProveedores',next)]);
 assert.equal(cloud.docs.get(doc('ingresosFinancieros','income')).fondosUtilizados,0);
 assert.equal(cloud.docs.get(doc('ingresosFinancieros','income')).fondosAplicaciones.length,0);
});
await test('Compra y pago automático cambian juntos sin duplicar ni conservar mapas antiguos',async()=>{
 init();const f=plan();const p={...payment('auto'),autoGenerado:true,compraProveedorId:'purchase',financiamiento:f};
 const c={id:'purchase',activo:true,condicionPagoSnapshot:'Contado',fechaCompra:'2026-12-09',financiamientoContado:f};context.appData.pagosProveedores=[p];context.appData.comprasProveedores=[c];
 await shared([entry('comprasProveedores',c),entry('pagosProveedores',p)]);
 const nextP={...context.appData.pagosProveedores[0],financiamiento:operational()},nextC={...context.appData.comprasProveedores[0],financiamientoContado:operational()};
 context.appData.pagosProveedores=[nextP];context.appData.comprasProveedores=[nextC];await shared([entry('comprasProveedores',nextC),entry('pagosProveedores',nextP)]);
 assert.deepEqual(cloud.docs.get(doc('comprasProveedores','purchase')).financiamientoContado,operational());
 assert.deepEqual(cloud.docs.get(doc('pagosProveedores','auto')).financiamiento,operational());
 assert.equal(cloud.docs.get(doc('prestamosFinancieros','loan')).fondosAplicaciones.length,0);
 assert.equal(cloud.docs.get(principalPath).propiosPrincipal.movimientos.length,0);
});
await test('Reserva inconsistente o revisión concurrente impide liberar parcialmente',async()=>{
 init();const p={...payment(),financiamiento:plan()};context.appData.pagosProveedores=[p];await shared([entry('pagosProveedores',p)]);
 const next={...context.appData.pagosProveedores[0],financiamiento:operational()};
 await assert.rejects(shared([entry('pagosProveedores',{...next,revisionFinanciamiento:0})]),/otro equipo/);
 cloud.docs.get(doc('prestamosFinancieros','loan')).fondosAplicaciones[0].monto=1;
 const before=clone([...cloud.docs]);await assert.rejects(shared([entry('pagosProveedores',next)]),/reserva del origen/);assert.deepEqual(clone([...cloud.docs]),before);
});
await test('Edición y anulación sin Financiero nunca debitan la principal',async()=>{
 init(0);let p=payment();context.appData.pagosProveedores=[p];await shared([entry('pagosProveedores',p)]);
 for(const changes of [{montoPagado:21000},{activo:false,estado:'Anulado'}]){
  p={...context.appData.pagosProveedores[0],...changes};context.appData.pagosProveedores=[p];await shared([entry('pagosProveedores',p)]);assert.equal(run('getCuentaPrincipalSaldo().saldo'),0);
 }
});
await test('Históricos sin marca y repartos anteriores conservan su débito',async()=>{
 init(30000);const p={...payment(),financiamiento:{origen:'propios',prestamoId:'',montoPrestamo:0}};
 context.appData.pagosProveedores=[p];assert.equal(run('getCuentaPrincipalSaldo().saldo'),10000);
 p.financiamiento={...operational(),repartoSimple:1,propios:[{cuentaBancoId:'main',monto:20000}]};assert.equal(run('getCuentaPrincipalSaldo().saldo'),10000);
});
await test('No acepta una marca operativa con fuentes o conversión residuales',async()=>{
 for(const extra of [{prestamoId:'loan'},{fuentes:[{tipo:'prestamo',id:'loan',monto:1}]},{conversion:{}},{aplicaciones:[]},{montoPrestamo:1}]){
  context.p={...payment(),financiamiento:{...operational(),...extra}};assert.match(run('validateFinanciamientoPago(p)'),/no puede conservar/);
 }
});
await test('Volver a Financiero aplica fondos una sola vez y mantiene control de saldo',async()=>{
 init(10000);const p=payment();context.appData.pagosProveedores=[p];await shared([entry('pagosProveedores',p)]);
 const next={...context.appData.pagosProveedores[0],financiamiento:plan()};context.appData.pagosProveedores=[next];await shared([entry('pagosProveedores',next)]);
 assert.equal(cloud.docs.get(principalPath).propiosPrincipal.movimientos[0].monto,-8000);
 assert.equal(cloud.docs.get(doc('prestamosFinancieros','loan')).fondosAplicaciones[0].monto,12000);
 await shared([entry('pagosProveedores',next)]);assert.equal(cloud.docs.get(principalPath).propiosPrincipal.movimientos.length,1);
});
await test('Compra y pago con elecciones distintas abortan todo el grupo',async()=>{
 init();const p={...payment('auto'),autoGenerado:true,compraProveedorId:'purchase'};
 const c={id:'purchase',activo:true,condicionPagoSnapshot:'Contado',fechaCompra:'2026-12-09',financiamientoContado:plan()};
 context.appData.pagosProveedores=[p];context.appData.comprasProveedores=[c];const before=clone([...cloud.docs]);
 await assert.rejects(shared([entry('comprasProveedores',c),entry('pagosProveedores',p)]),/Guarda juntos/);assert.deepEqual(clone([...cloud.docs]),before);
});
await test('Cambiar a modo operativo conserva la protección de períodos cerrados',async()=>{
 init();context.isWorkPeriodClosed=()=>true;
 await assert.rejects(shared([entry('pagosProveedores',payment())]),/período cerrado/);
 assert(!cloud.docs.has(doc('pagosProveedores','p')));context.isWorkPeriodClosed=()=>false;
});
console.log(`${count} casos E3 aprobados. Transacciones simuladas, sin red ni datos reales.`);
})().catch(error=>{console.error(error);process.exitCode=1;});
