'use strict';
// Datos ficticios y funciones aisladas. No arranca la app, no usa almacenamiento real ni red.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const names = ['applyCasaCreditRegularization','renderCasaCreditRegularization','sumMoney','buildCasaCreditRegularizationPlan','applyCasaCreditRegularizationPlan','getFondosOperaciones','getAbonosFondosOperaciones','fondosOperacionKey','isCasaCreditRegularized','validateCasaCreditRegularization','isCasaCreditRegularizationOnlyChange','casaRegularizationOriginalSignature','roundMoney','parseMoney','casaCreditoAbonoPrincipal','casaCreditoAbonoIntereses','readCasaCreditPaymentAmounts','bindCasaCreditAbonoForm','isCasaCreditPaymentMethod','isCasaCreditRecord','casaCreditNeedsFundingReview','isCasaCreditForm','normalizeCasaCreditStatus','normalizeCasaGastoRecord','repartoSimpleBankFields','isRepartoSimple','getFondosPartes','isFondosCompartidos','casaCreditoAbonos','casaCreditoSaldo','getCasaCashRecords','isCasaCreditoPendiente','validateCasaCreditLedger','readRepartoSimpleForm'];
const context = {
  appData: {cuentasBancos:[{id:'tc',tipoFondos:'Crédito'},{id:'propia',tipoFondos:'Propios'}]},
  cleanText:v=>String(v??'').trim(), normalizeKeyForCompare:v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),
  findPaymentMethodByValue:()=>null, getCanonicalBankId:id=>id,
  isPlainObject:v=>v&&typeof v==='object'&&!Array.isArray(v), nowIso:()=> '2026-12-11T12:00:00Z',
  parseMoney:Number, roundMoney:v=>Math.round(v*100)/100, sumMoney:(a,f)=>a.reduce((s,x)=>s+f(x),0),
  fondosControlFields:()=>({}), normalizeFinanciamientoPago:v=>v, generateId:()=>{throw Error('Unexpected ID generation');},
  toDateInputValue:v=>v, todayInputValue:()=> '2026-12-11', normalizeBankType:v=>v||'',
  getBankTypeForPaymentMethod:v=>v==='Tarjeta'?'Tarjeta':'',
  bancoFechaValida:v=>/^\d{4}-\d{2}-\d{2}$/.test(v), isWorkPeriodClosed:()=>false,
  bankConsolidationSignature:JSON.stringify,
  FormData:class { constructor(form){this.fields=form.fields;} get(k){return this.fields[k]??null;} },
};
vm.createContext(context);
for(const name of names){const start=source.indexOf(`  function ${name}(`);assert(start>=0,name);const end=source.indexOf('\n  }',start)+4;vm.runInContext(source.slice(start,end),context);}
let checks=0;
function check(name,fn){fn();checks++;console.log('OK',name);}
Object.assign(context,{clonePlainObject:v=>JSON.parse(JSON.stringify(v)),isCloudDeletedRecord:()=>false,getCuentaPrincipalSaldo:()=>({bank:{id:'own'},saldo:4321})});
const banks=[{id:'credit',tipoFondos:'Crédito'},{id:'own',tipoFondos:'Propios'}];
const records=Array.from({length:32},(_,i)=>({id:`old-${i}`,fecha:'2026-11-20',monto:i===31?50843.98:1000,activo:true,metodoPagoId:'Tarjeta',cuentaBancoId:'credit',categoriaCasaId:'hogar',descripcion:`Histórico ${i}`,estadoCreditoCasa:'',createdAt:'2026-11-20T12:00:00Z',updatedAt:'2026-11-20T12:00:00Z'}));
const rent={...records[0],id:'rent',fecha:'2026-12-02',monto:18315,descripcion:'Renta de casa'};
const data={cuentasBancos:banks,casaGastos:[...records,rent],cierresMensuales:[{id:'old-close',snapshotCierre:{frozen:123}}]};
context.appData=data;
const plan=context.buildCasaCreditRegularizationPlan(data,'2026-12-01');
const next=context.applyCasaCreditRegularizationPlan(data,plan,'2026-12-12T01:00:00Z','synthetic-batch','synthetic-backup');
check('Selecciona exactamente los 32 antiguos y conserva renta C$18315',()=>{assert.equal(plan.records.length,32);assert.equal(plan.total,81843.98);assert.equal(next.casaGastos.find(r=>r.id==='rent'),rent);assert(!context.isCasaCreditRegularized(rent));});
check('Conserva todos los registros, IDs e históricos sin reescribir originales',()=>{assert.equal(next.casaGastos.length,33);assert.equal(JSON.stringify(data.casaGastos),JSON.stringify([...records,rent]));assert.equal(next.cierresMensuales,data.cierresMensuales);for(let i=0;i<32;i++){assert.equal(next.casaGastos[i].id,records[i].id);assert.equal(context.casaRegularizationOriginalSignature(next.casaGastos[i]),context.casaRegularizationOriginalSignature(records[i]));}});
check('Solo queda pendiente la renta y no se inventan abonos',()=>{context.appData=next;assert.equal(next.casaGastos.filter(context.isCasaCreditoPendiente).length,1);assert.equal(context.casaCreditoSaldo(rent),18315);assert(next.casaGastos.every(r=>context.casaCreditoAbonos(r).length===0));});
check('Aplicaciones y efectivo quedan iguales sin crear salidas',()=>{assert.equal(JSON.stringify(context.getFondosOperaciones(data)),JSON.stringify(context.getFondosOperaciones(next)));assert.equal(context.getCasaCashRecords(next).length,0);});
check('JSON y normalización conservan regularización y gastos originales',()=>{const r=context.normalizeCasaGastoRecord(JSON.parse(JSON.stringify(next.casaGastos[0])));assert(context.isCasaCreditRegularized(r));assert.equal(r.regularizacionCreditoCasa.montoOriginal,1000);assert.equal(r.id,'old-0');});
check('Los cortes anteriores conservan su tratamiento original',()=>{const cutoff='2026-11-30T23:59:59Z';assert(!context.isCasaCreditRegularized(next.casaGastos[0],cutoff));assert.equal(context.getCasaCashRecords({...data,excelFinanceCutoffAt:cutoff}).length,context.getCasaCashRecords({...next,excelFinanceCutoffAt:cutoff}).length);});
check('Repetir el mismo plan no regulariza dos veces',()=>{assert.throws(()=>context.applyCasaCreditRegularizationPlan(next,plan,'2026-12-12T01:00:00Z','repeat','repeat'),/No hay créditos/);});
check('Cambiar un original después de revisar invalida todo el plan',()=>{const changed={...data,casaGastos:data.casaGastos.map(r=>r.id==='old-0'?{...r,monto:1001}:r)};assert.throws(()=>context.applyCasaCreditRegularizationPlan(changed,plan,'2026-12-12T01:00:00Z','x','x'),/cambiaron/);});
check('No regulariza créditos con abonos ni control nuevo',()=>{assert.throws(()=>context.buildCasaCreditRegularizationPlan({...data,casaGastos:[{...records[0],creditoCasaVersion:1,abonosCreditoCasa:[]}]},'2026-12-01'),/abonos o fondos/);});
check('No regulariza créditos con fondos de otro origen',()=>{assert.throws(()=>context.buildCasaCreditRegularizationPlan({...data,casaGastos:[{...records[0],financiamiento:{repartoSimple:1,origen:'propios',propios:[{cuentaBancoId:'own',monto:1000}]}}]},'2026-12-01'),/abonos o fondos/);});
check('Se rechaza quitar o reescribir la marca histórica',()=>{assert.match(context.validateCasaCreditRegularization(records[0],next.casaGastos[0],data),/quitar/);assert.match(context.validateCasaCreditRegularization({...next.casaGastos[0],regularizacionCreditoCasa:{...next.casaGastos[0].regularizacionCreditoCasa,motivo:'Otro'}},next.casaGastos[0],data),/no se reescribe/);});
check('Se rechaza modificar el gasto durante la regularización',()=>{assert.match(context.validateCasaCreditRegularization({...next.casaGastos[0],descripcion:'Cambio'},records[0],data),/modificar el gasto/);});
check('Si cambia el saldo propio se aborta toda la operación',()=>{context.getCuentaPrincipalSaldo=d=>({saldo:d.casaGastos.some(r=>r.regularizacionCreditoCasa)?4320:4321});assert.throws(()=>context.applyCasaCreditRegularizationPlan(data,plan,'2026-12-12T01:00:00Z','x','x'),/alteraría fondos/);});
const store=new Map(),changes=[];let message='',failBackup=false;
Object.assign(context,{STORAGE_KEY:'synthetic-data',casaState:{month:'12',year:'2026',regularizationPlan:plan},
 requireRolePermission:()=>true,canCurrentRole:()=>true,generateId:()=> 'test-batch',renderRoute:()=>{},
 getCuentaPrincipalSaldo:()=>({saldo:4321}),notifyAction:(_,text)=>{message=text;},
 registerSessionChange:change=>changes.push(change),registerActivity:()=>{},
 escapeHtml:v=>String(v??''),formatMoney:v=>`C$${v}`,formatDate:v=>v,formatDateTime:v=>v,
 localStorage:{getItem:key=>store.has(key)?store.get(key):null,setItem:(key,value)=>{if(failBackup)throw Error('Respaldo lleno');store.set(key,value);}},
 persistFundingOperation:()=>{store.set('synthetic-data',JSON.stringify(context.appData));return true;}});
check('Vista previa concreta muestra 32 registros y cero salida de fondos',()=>{context.appData=data;const html=context.renderCasaCreditRegularization();assert.match(html,/<details open>/);assert.match(html,/32 registros/);assert.match(html,/Salida de fondos: C\$0.00/);});
check('Aplicación guarda respaldo de 32 originales y encola solo sus IDs',()=>{
 context.appData=data;context.casaState.regularizationPlan=plan;context.applyCasaCreditRegularization();
 const backup=JSON.parse(store.get('KSA_PRACTIKA_CASA_REGULARIZACION_test-batch'));assert.equal(backup.records.length,32);assert(backup.records.every(r=>!r.regularizacionCreditoCasa));
 assert.equal(changes.length,32);assert(!changes.some(c=>c.recordId==='rent'));assert.equal(JSON.stringify(context.appData.casaGastos.find(r=>r.id==='rent')),JSON.stringify(rent));
 assert.equal(context.casaState.regularizationPlan,null);
});
check('No sobrescribe un respaldo existente ni cambia datos',()=>{context.appData=data;context.casaState.regularizationPlan=plan;const saved=store.get('KSA_PRACTIKA_CASA_REGULARIZACION_test-batch');context.applyCasaCreditRegularization();assert.equal(store.get('KSA_PRACTIKA_CASA_REGULARIZACION_test-batch'),saved);assert.equal(context.appData.casaGastos.filter(r=>context.isCasaCreditRegularized(r)).length,0);assert.match(message,/ya existe/);});
check('Fallo de respaldo impide regularizar datos',()=>{store.clear();failBackup=true;context.appData=data;context.casaState.regularizationPlan=plan;context.applyCasaCreditRegularization();assert.equal(context.appData.casaGastos.filter(r=>context.isCasaCreditRegularized(r)).length,0);failBackup=false;});
check('Fallo al guardar restaura los originales y no encola cambios',()=>{store.clear();changes.length=0;context.appData=data;context.casaState.regularizationPlan=plan;context.persistFundingOperation=before=>{context.appData=before;return false;};context.applyCasaCreditRegularization();assert.equal(context.appData.casaGastos.filter(r=>context.isCasaCreditRegularized(r)).length,0);assert.equal(changes.length,0);});
console.log(`${checks} comprobaciones de regularización aprobadas, sin red ni datos reales.`);
