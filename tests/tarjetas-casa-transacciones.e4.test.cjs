'use strict';
// Transacciones simuladas con documentos ficticios. No carga SDK, navegador ni red.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
function extract(name) { const m = new RegExp(`^( {2,4})(?:async )?function ${name}\\(`,'m').exec(source); assert(m,name);return source.slice(m.index,source.indexOf('\n'+m[1]+'}',m.index)+m[1].length+2); }
const context=vm.createContext({appData:{},STORAGE_KEY:'synthetic',cleanText:v=>String(v??'').trim(),isPlainObject:v=>v!==null&&typeof v==='object'&&!Array.isArray(v),
 roundMoney:v=>Math.round((v+Number.EPSILON)*100)/100,sumMoney:(a,fn)=>Math.round(a.reduce((s,x)=>s+fn(x),0)*100)/100,
 nowIso:()=> '2026-12-09T12:00:00.000Z',isCloudDeletedRecord:r=>!!r._deleted,ingresoFinancieroNeto:r=>r.ventaBruta-r.costo,
 bancoFechaValida:v=>/^\d{4}-\d{2}-\d{2}$/.test(v),isWorkPeriodClosed:()=>false,getCanonicalBankId:v=>v,
 canCurrentRole:()=>true,sanitizeFirestoreDocId:v=>v,stripUndefinedForFirestore:clone,FIRESTORE_WORKSPACE_ID_PLACEHOLDER:'test',FIRESTORE_METADATA_SYSTEM_ID:'system',FIRESTORE_IMPORT_BATCH_LIMIT:450,
 getFirestoreTimestampValue:()=> 'stamp',simpleHashText:v=>require('node:crypto').createHash('sha256').update(v).digest('hex'),bankConsolidationSignature:JSON.stringify,
 validatePrestamosFinancieros:()=>[],validateBancoTransition:()=>'',localStorage:{setItem:()=>{}},
 getBankTypeForPaymentMethod:v=>v==='Tarjeta'?'Tarjeta':'',parseMoney:Number,normalizeBankType:v=>v||'',toDateInputValue:v=>v,todayInputValue:()=> '2026-12-09',isCasaCreditPaymentMethod:()=>false,
 normalizeCasaCreditStatus:v=>v,findAutoPagoCompraContado:(id,records)=>records.find(r=>r.compraProveedorId===id&&r.autoGenerado),
 getBankAccountDisplayName:id=>context.appData.cuentasBancos.find(b=>b.id===id)?.nombre||id,
 financieroMoney:(n,c)=>c+' '+n.toFixed(2),parseFinanciamientoPool:()=>null,
 xlsxText:value=>({type:'string',value}),xlsxMoney:value=>({type:'number',value}),xlsxCurrency:value=>({type:'number',value}),xlsxNumber:value=>({type:'number',value}),xlsxDate:value=>({type:'string',value})
});
for(const name of ['normalizeCasaGastoRecord','fondosControlFields','isCasaCreditRegularized','validateCasaCreditRegularization','isCasaCreditRegularizationOnlyChange','casaRegularizationOriginalSignature','getCasaCashRecords','isCasaCreditRecord','casaCreditNeedsFundingReview','casaCreditoAbonos','casaCreditoAbonoPrincipal','casaCreditoAbonoIntereses','casaCreditoSaldo','validateCasaCreditLedger','isCasaCreditAbonoOnlyChange','isFondosCompartidos','isRepartoSimple','fondosOperacionKey','bancoCentavos','bancoAbonos','getAbonosFondosOperaciones','getFondosOperaciones','getFondosPartes','getFuenteFinanciera','getFondosAplicacionesSnapshot','fondosReservaKey','getFuenteFinancieraFondos','validateFuenteFinancieraTransition','parseFondosSeleccion','fondosSeleccion','buildFondosCompartidos','validateFondosCompartidos','validateRepartoSimple','buildRepartoSimple','getCuentaPrincipalPropios','validatePropiosPrincipal','buildPropiosPrincipalInicio','principalRecordMovimientos','updatePrincipalMovimientos','getCuentaPrincipalSaldo','buildAbonoBancoFondos','validateAbonoBancoFondos','normalizeFinanciamientoPago','fondosOperationSignature','preparePrincipalCloudLedger','commitPrincipalStandaloneEntries','commitFondosCompartidosEntries','remapFinanciamientoConversion','getFondosAuditParts','fondosExcelCells','validateFundingReplacement','repartoSimpleBankFields']) vm.runInContext(extract(name),context);
const run=code=>vm.runInContext(code,context);
function fixture(){return {cuentasBancos:[{id:'main',nombre:'BAC C$ Débito KLM',activo:true},{id:'fin',nombre:'Otra cuenta',activo:true},{id:'card',nombre:'Tarjeta',activo:true}],cobros:[],pagosProveedores:[],comprasProveedores:[],gastos:[],casaGastos:[],prestamosFinancieros:[{id:'loan',activo:true,moneda:'NIO',fechaDesembolso:'2026-12-01',netoRecibido:12000,abonos:[],revisionFinanciamiento:0}],ingresosFinancieros:[],tiposCambioFinancieros:[]};}
function fakeFirestore(){const docs=new Map();const api={doc:(_, ...args)=>({path:args.join('/'),parent:{id:args.at(-2)}}),runTransaction:async(_,fn)=>{let writing=false;const writes=[];const result=await fn({get:async ref=>{assert.equal(writing,false,'Todas las lecturas preceden escrituras');const r=docs.get(ref.path);return {exists:()=>!!r,data:()=>clone(r)};},set:(ref,payload)=>{writing=true;writes.push([ref.path,clone(payload)]);}});for(const [key,value]of writes)docs.set(key,{...docs.get(key),...value});return result;}};return {docs,api};}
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
function credit(){
 context.appData.cuentasBancos[0].tipoFondos='Propios';context.appData.cuentasBancos[2].tipoFondos='Crédito';
 const r={id:'credit',fecha:'2026-12-02',monto:10000,activo:true,metodoPagoId:'Tarjeta',categoriaCasaId:'hogar',cuentaBancoId:'card',estadoCreditoCasa:'',financiamiento:{repartoSimple:1,origen:'propios',montoPrestamo:0,propios:[{cuentaBancoId:'card',monto:10000}]},revisionFinanciamiento:0};
 cloud.docs.set(doc('casaGastos',r.id),clone(r));return r;
}
function nextCredit(r,principal=1500,intereses=300){return {...r,estadoCreditoCasa:'Pendiente',creditoCasaVersion:1,financiamiento:{repartoSimple:1,origen:'propios',prestamoId:'',montoPrestamo:0,moneda:'NIO',propios:[]},abonosCreditoCasa:[{id:'ab',fecha:'2026-12-09',principal,intereses,monto:principal+intereses,cuentaBancoId:'main',activo:true,createdAt:'2026-12-09T12:00:00Z'}]};}
(async()=>{
await test('Primer abono Tarjeta legado en mes de compra cerrado descuenta el total una vez',async()=>{
 init();const previous=credit(),next=nextCredit(previous);context.isWorkPeriodClosed=p=>p==='2026-12';
 // El abono es de enero: la compra original permanece en diciembre cerrado.
 next.abonosCreditoCasa[0].fecha='2027-01-09';context.appData.casaGastos=[next];
 await shared([entry('casaGastos',next)]);const remote=cloud.docs.get(doc('casaGastos','credit'));
 assert.equal(remote.abonosCreditoCasa[0].principal,1500);assert.equal(remote.abonosCreditoCasa[0].intereses,300);
 assert.equal(cloud.docs.get(principalPath).propiosPrincipal.movimientos[0].monto,-1800);
});
await test('Reintento confirmado de abono no duplica el débito propio',async()=>{
 context.isWorkPeriodClosed=()=>false;init();const next=nextCredit(credit());context.appData.casaGastos=[next];
 const entries=[entry('casaGastos',next)];await shared(entries);await shared(entries);
 const control=cloud.docs.get(principalPath).propiosPrincipal;assert.equal(control.movimientos.length,1);assert.equal(control.movimientos[0].monto,-1800);
});
await test('Pago solo intereses no reduce principal y sí descuenta fondos propios',async()=>{
 init();const next=nextCredit(credit(),0,300);context.appData.casaGastos=[next];await shared([entry('casaGastos',next)]);
 assert.equal(cloud.docs.get(principalPath).propiosPrincipal.movimientos[0].monto,-300);
 context.record=cloud.docs.get(doc('casaGastos','credit'));assert.equal(run('casaCreditoSaldo(record)'),10000);
});
await test('Abono con intereses se rechaza atómicamente por saldo propio insuficiente',async()=>{
 init(1700);const previous=credit(),next=nextCredit(previous);context.appData.casaGastos=[next];const before=clone(cloud.docs.get(principalPath));
 await assert.rejects(shared([entry('casaGastos',next)]),/Saldo propio insuficiente/);
 assert.deepEqual(cloud.docs.get(doc('casaGastos','credit')),previous);assert.deepEqual(cloud.docs.get(principalPath),before);
});
await test('Anular abono revierte total y conserva desglose en transacción',async()=>{
 init();const next=nextCredit(credit());context.appData.casaGastos=[next];await shared([entry('casaGastos',next)]);
 const canceled=clone(cloud.docs.get(doc('casaGastos','credit')));Object.assign(canceled.abonosCreditoCasa[0],{activo:false,motivoAnulacion:'Prueba',anuladoAt:'2026-12-09T13:00:00Z'});
 context.appData.casaGastos=[canceled];await shared([entry('casaGastos',canceled)]);
 assert.equal(cloud.docs.get(principalPath).propiosPrincipal.movimientos.length,0);
 assert.equal(cloud.docs.get(doc('casaGastos','credit')).abonosCreditoCasa[0].intereses,300);
});
function historical(){const r=credit();r.fecha='2026-11-02';cloud.docs.set(doc('casaGastos',r.id),clone(r));return r;}
function regularized(r){return {...r,fondosControlado:true,regularizacionCreditoCasa:{version:1,id:'synthetic-reg',anterioresA:'2026-12-01',registradoAt:'2026-12-09T12:00:00Z',respaldoKey:'synthetic-backup',motivo:'Autorizado sin fondos',montoOriginal:r.monto,sinMovimientoFondos:true}};}
await test('Regularización de período antiguo cerrado no escribe cuenta principal ni fuentes',async()=>{
 init();const previous=historical(),payload=regularized(previous);context.appData.casaGastos=[payload];context.isWorkPeriodClosed=()=>true;
 const own=clone(cloud.docs.get(principalPath)),loan=clone(cloud.docs.get(doc('prestamosFinancieros','loan')));
 await shared([entry('casaGastos',payload)]);
 assert.deepEqual(cloud.docs.get(principalPath),own);assert.deepEqual(cloud.docs.get(doc('prestamosFinancieros','loan')),loan);
 assert.equal(cloud.docs.get(doc('casaGastos','credit')).monto,previous.monto);assert(cloud.docs.get(doc('casaGastos','credit')).regularizacionCreditoCasa);
});
await test('Reintento de regularización no duplica historial ni mueve fondos',async()=>{
 context.isWorkPeriodClosed=()=>false;init();const payload=regularized(historical());context.appData.casaGastos=[payload];const entries=[entry('casaGastos',payload)];await shared(entries);await shared(entries);
 assert.equal((cloud.docs.get(principalPath).propiosPrincipal.movimientos||[]).length,0);assert.equal(cloud.docs.get(doc('casaGastos','credit')).regularizacionCreditoCasa.id,'synthetic-reg');
});
await test('La regularización exige permiso de administrador',async()=>{
 init();const payload=regularized(historical());context.appData.casaGastos=[payload];context.canCurrentRole=role=>role!=='editCatalogs';
 await assert.rejects(shared([entry('casaGastos',payload)]),/Administrador/);assert(!cloud.docs.get(doc('casaGastos','credit')).regularizacionCreditoCasa);context.canCurrentRole=()=>true;
});
await test('Cambio remoto del importe aborta regularización sin sobrescribirlo',async()=>{
 init();const previous=historical(),payload=regularized(previous);context.appData.casaGastos=[payload];cloud.docs.get(doc('casaGastos','credit')).monto=10001;
 await assert.rejects(shared([entry('casaGastos',payload)]),/modificar el gasto/);assert.equal(cloud.docs.get(doc('casaGastos','credit')).monto,10001);
});
console.log(`${count} transacciones ficticias aprobadas. Sin SDK ni red.`);
})().catch(error=>{console.error(error);process.exitCode=1;});
