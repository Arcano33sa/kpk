'use strict';
// Datos ficticios y funciones aisladas. No arranca la app, no usa almacenamiento real ni red.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const path = require('node:path');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const names = ['isCasaCreditRegularized','validateCasaCreditRegularization','isCasaCreditRegularizationOnlyChange','casaRegularizationOriginalSignature','roundMoney','parseMoney','casaCreditoAbonoPrincipal','casaCreditoAbonoIntereses','readCasaCreditPaymentAmounts','bindCasaCreditAbonoForm','isCasaCreditPaymentMethod','isCasaCreditRecord','casaCreditNeedsFundingReview','isCasaCreditForm','normalizeCasaCreditStatus','normalizeCasaGastoRecord','repartoSimpleBankFields','isRepartoSimple','getFondosPartes','isFondosCompartidos','casaCreditoAbonos','casaCreditoSaldo','getCasaCashRecords','isCasaCreditoPendiente','validateCasaCreditLedger','readRepartoSimpleForm'];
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
function check(label,fn){fn();checks++;console.log('OK',label);}
const base={id:'renta',fecha:'2026-12-02',monto:10000,activo:true,metodoPagoId:'Tarjeta',cuentaBancoId:'tc',categoriaCasaId:'hogar',estadoCreditoCasa:'',financiamiento:{repartoSimple:1,origen:'propios',propios:[{tipo:'cuenta',cuentaBancoId:'tc',monto:10000}]}};
check('Tarjeta + cuenta Crédito se reconoce y queda pendiente',()=>{assert(context.isCasaCreditRecord(base));assert(context.isCasaCreditoPendiente(base));assert.equal(context.casaCreditoSaldo(base),10000);});
check('La compra a crédito no descuenta fondos propios',()=>assert.equal(context.getCasaCashRecords({...context.appData,casaGastos:[base]}).length,0));
check('Tarjeta de fondos propios conserva su salida',()=>{const r={...base,cuentaBancoId:'propia',financiamiento:{repartoSimple:1,origen:'propios',propios:[{cuentaBancoId:'propia',monto:10000}]}};assert(!context.isCasaCreditoPendiente(r));assert.equal(context.getCasaCashRecords({...context.appData,casaGastos:[r]}).length,1);});
check('Crédito por método mantiene compatibilidad',()=>assert(context.isCasaCreditoPendiente({...base,metodoPagoId:'Crédito'})));
check('Pagados y anulados no reabren deuda',()=>{assert(!context.isCasaCreditoPendiente({...base,estadoCreditoCasa:'Pagado'}));assert(!context.isCasaCreditoPendiente({...base,activo:false}));});
check('Normalización preserva la cuenta de tarjeta y su ID',()=>{const r=context.normalizeCasaGastoRecord({...base,financiamiento:{repartoSimple:1,propios:[{cuentaBancoId:'propia',monto:10000}]}});assert.equal(r.cuentaBancoId,'tc');assert.equal(r.id,'renta');});
check('Fondos reales de otra cuenta requieren revisión y conservan salida',()=>{const r={...base,financiamiento:{repartoSimple:1,propios:[{cuentaBancoId:'propia',monto:10000}]}};assert(context.casaCreditNeedsFundingReview(r));assert.equal(context.getCasaCashRecords({...context.appData,casaGastos:[r]}).length,1);});
check('Fondos de Financiero requieren revisión',()=>assert(context.casaCreditNeedsFundingReview({...base,financiamiento:{version:4,fuentes:[{tipo:'ingreso',id:'i',monto:10000}]}})));
check('Los cortes históricos mantienen su tratamiento',()=>assert.equal(context.getCasaCashRecords({...context.appData,casaGastos:[base],excelFinanceCutoffAt:'2026-12-10T12:00:00Z'}).length,1));
const abono={id:'a',fecha:'2026-12-11',monto:1500,cuentaBancoId:'propia',activo:true,createdAt:'2026-12-11T12:00:00Z'};
const ledger={...base,estadoCreditoCasa:'Pendiente',creditoCasaVersion:1,financiamiento:{repartoSimple:1,origen:'propios',propios:[]},abonosCreditoCasa:[abono]};
check('Abono reduce deuda y genera una sola salida',()=>{assert.equal(context.validateCasaCreditLedger(ledger,base),'');assert.equal(context.casaCreditoSaldo(ledger),8500);const cash=context.getCasaCashRecords({...context.appData,casaGastos:[ledger]});assert.equal(cash.length,1);assert.equal(cash[0].monto,1500);assert(!context.isCasaCreditRecord(cash[0]));});
check('Anular abono restituye saldo sin borrar historial',()=>{const r={...ledger,abonosCreditoCasa:[{...abono,activo:false,motivoAnulacion:'Error',anuladoAt:'2026-12-11T13:00:00Z'}]};assert.equal(context.validateCasaCreditLedger(r,ledger),'');assert.equal(context.casaCreditoSaldo(r),10000);assert.equal(context.getCasaCashRecords({...context.appData,casaGastos:[r]})[0].activo,false);});
check('Sobreabono rechazado',()=>assert.match(context.validateCasaCreditLedger({...ledger,abonosCreditoCasa:[{...abono,monto:10001}]},base),/supera/));
check('Formulario Tarjeta + Crédito omite reparto de fondos al comprar',()=>{const form={fields:{metodoPagoId:'Tarjeta',creditoCuentaBancoId:'tc',estadoCreditoCasa:'Pendiente'},matches:()=>true,querySelector:()=>({dataset:{fundingOriginal:'null'}})};const funding=context.readRepartoSimpleForm(form,10000);assert.equal(funding.propios.length,0);assert.equal(funding.montoPrestamo,0);});
for (const name of ['saveCasaCreditAbono','validateRepartoSimple']) {
  const start=source.indexOf(`  function ${name}(`), end=source.indexOf('\n  }',start)+4;
  vm.runInContext(source.slice(start,end),context);
}
Object.assign(context, {
  requireRolePermission:()=>true,casaState:{},getActiveBankRecords:()=>context.appData.cuentasBancos,
  getCatalogRecordById:(_,id)=>context.appData.cuentasBancos.find(b=>b.id===id),
  showFormValidationError:(_,message)=>{context.lastError=message;},
  getCuentaPrincipalSaldo:()=>({bank:null,egresos:[]}),
  generateId:()=> 'abono-sintetico',
  persistCasaCreditChange:(before,next)=>{context.saved=next;}
});
const paymentForm={dataset:{casaCreditAbono:base.id},fields:{fecha:'2026-12-11',principal:'1500',intereses:'0',cuentaBancoId:'propia'}};
check('Guardado de abono legado Tarjeta conserva ID, cuenta y una sola salida',()=>{
  context.appData.casaGastos=[base];context.saved=null;context.lastError='';context.saveCasaCreditAbono(paymentForm);
  assert.equal(context.lastError,'');assert.equal(context.saved.id,base.id);assert.equal(context.saved.cuentaBancoId,'tc');
  assert.equal(context.saved.estadoCreditoCasa,'Pendiente');assert.equal(context.saved.financiamiento.propios.length,0);
  assert.equal(context.casaCreditoSaldo(context.saved),8500);
  assert.equal(context.getCasaCashRecords({...context.appData,casaGastos:[context.saved]}).reduce((sum,r)=>sum+(r.activo?r.monto:0),0),1500);
});
check('Guardado bloqueado si existen fondos de otra cuenta',()=>{
  context.appData.casaGastos=[{...base,financiamiento:{repartoSimple:1,propios:[{cuentaBancoId:'propia',monto:10000}]}}];
  context.saved=null;context.lastError='';context.saveCasaCreditAbono(paymentForm);
  assert.equal(context.saved,null);assert.match(context.lastError,/fondos ya aplicados/);
});
check('Guardado de sobreabono bloqueado sin persistir',()=>{
  context.appData.casaGastos=[base];context.saved=null;context.lastError='';
  context.saveCasaCreditAbono({...paymentForm,fields:{...paymentForm.fields,principal:'10001'}});
  assert.equal(context.saved,null);assert.match(context.lastError,/supera/);
});
function saveAmounts(principal,intereses,extra={}) {
  context.appData.casaGastos=[base];context.saved=null;context.lastError='';
  context.saveCasaCreditAbono({...paymentForm,fields:{...paymentForm.fields,principal:String(principal),intereses:String(intereses),...extra}});
  return context.saved;
}
check('Principal 1500 + intereses 300: deuda 8500, salida 1800',()=>{
  const r=saveAmounts(1500,300,{totalPagado:'1'});assert.equal(context.lastError,'');assert(r);
  assert.equal(context.casaCreditoSaldo(r),8500);assert.equal(r.abonosCreditoCasa[0].monto,1800);
  assert.equal(r.abonosCreditoCasa[0].principal,1500);assert.equal(r.abonosCreditoCasa[0].intereses,300);
  const cash=context.getCasaCashRecords({...context.appData,casaGastos:[r]});assert.equal(cash.length,1);assert.equal(cash[0].monto,1800);assert.equal(cash[0].financiamiento.propios[0].monto,1800);
});
check('Solo intereses conserva principal pendiente',()=>{
  const r=saveAmounts(0,300);assert(r);assert.equal(context.casaCreditoSaldo(r),10000);
  assert(context.isCasaCreditoPendiente(r));assert.equal(context.getCasaCashRecords({...context.appData,casaGastos:[r]})[0].monto,300);
});
check('Pago completo más intereses: principal saldado',()=>{
  const r=saveAmounts(10000,300);assert(r);assert.equal(context.casaCreditoSaldo(r),0);
  assert(!context.isCasaCreditoPendiente(r));assert.equal(r.abonosCreditoCasa[0].monto,10300);
});
for (const [label,p,i] of [['ambos cero',0,0],['principal negativo',-1,300],['interés negativo',1500,-1],['principal no numérico','no',300],['interés no numérico',1500,'no'],['principal con 3 decimales',1.001,0],['interés con 3 decimales',0,1.001],['principal excesivo',10001,0],['importe inseguro',1e20,0]]) {
  check(`Se rechaza ${label}`,()=>{assert.equal(saveAmounts(p,i),null);assert(context.lastError);});
}
check('Se limita el saldo propio usando el total con intereses',()=>{
  context.getCuentaPrincipalSaldo=()=>({bank:{id:'propia'},saldo:1700,egresos:[]});
  assert.equal(saveAmounts(1500,300),null);assert.match(context.lastError,/saldo propio/);
  context.getCuentaPrincipalSaldo=()=>({bank:null,egresos:[]});
});
check('Historial mixto mantiene abono anterior intacto',()=>{
  const newer={...abono,id:'b',principal:1000,intereses:200,monto:1200};
  const r={...ledger,abonosCreditoCasa:[abono,newer]};const before=JSON.stringify(abono);
  assert.equal(context.validateCasaCreditLedger(r,ledger),'');assert.equal(context.casaCreditoSaldo(r),7500);
  const normalized=context.normalizeCasaGastoRecord(r);assert.equal(JSON.stringify(normalized.abonosCreditoCasa[0]),before);
  assert.equal(normalized.abonosCreditoCasa[1].intereses,200);
});
check('Suma inconsistente del desglose rechazada',()=>{
  assert.match(context.validateCasaCreditLedger({...ledger,abonosCreditoCasa:[{...abono,principal:1000,intereses:200,monto:1500}]},base),/sumar/);
});
check('Desglose incompleto rechazado',()=>{
  assert.match(context.validateCasaCreditLedger({...ledger,abonosCreditoCasa:[{...abono,principal:1500}]},base),/juntos/);
});
check('No se puede reescribir principal/intereses conservando el total',()=>{
  const a={...abono,principal:1200,intereses:300},previous={...ledger,abonosCreditoCasa:[a]};
  const r={...previous,abonosCreditoCasa:[{...a,principal:1100,intereses:400}]};
  assert.match(context.validateCasaCreditLedger(r,previous),/no se reescriben/);
});
check('No se puede quitar el desglose de un abono existente',()=>{
  const previous={...ledger,abonosCreditoCasa:[{...abono,principal:1200,intereses:300}]};
  assert.match(context.validateCasaCreditLedger(ledger,previous),/no se reescriben/);
});
check('Anulación conserva desglose y restituye deuda y salida completa',()=>{
  const r=saveAmounts(1500,300);const a=r.abonosCreditoCasa[0];
  const canceled={...r,abonosCreditoCasa:[{...a,activo:false,motivoAnulacion:'Corrección',anuladoAt:'2026-12-11T13:00:00Z'}]};
  assert.equal(context.validateCasaCreditLedger(canceled,r),'');assert.equal(context.casaCreditoSaldo(canceled),10000);
  const cash=context.getCasaCashRecords({...context.appData,casaGastos:[canceled]});assert.equal(cash[0].activo,false);assert.equal(cash[0].monto,1800);
  assert.equal(canceled.abonosCreditoCasa[0].intereses,300);
});
check('Pago en período cerrado rechazado',()=>{
  context.isWorkPeriodClosed=()=>true;assert.equal(saveAmounts(1500,300),null);assert.match(context.lastError,/período cerrado/);context.isWorkPeriodClosed=()=>false;
});
check('Total visible se recalcula al cambiar importes',()=>{
  const total={value:''},events={},form={fields:{principal:'1500',intereses:'300'},querySelector:()=>total,addEventListener:(event,callback)=>events[event]=callback};
  context.bindCasaCreditAbonoForm(form);assert.equal(total.value,'1800.00');
  form.fields.principal='0';events.input();assert.equal(total.value,'300.00');
  form.fields.intereses='0.10';form.fields.principal='0.20';events.change();assert.equal(total.value,'0.30');
});
for (const name of ['renderCasaCreditStatusField','renderCasaCreditAccounts','annulCasaCreditAbono']) {
  const start=source.indexOf(`  function ${name}(`), end=source.indexOf('\n  }',start)+4;
  vm.runInContext(source.slice(start,end),context);
}
Object.assign(context, {
  escapeHtml:v=>String(v??''),formatMoney:v=>`C$${v}`,formatDate:v=>v,
  getBankAccountDisplayName:id=>id,canCurrentRole:()=>true,window:{prompt:()=> 'Corrección'},
});
check('Estado Pendiente con intereses; Parcial con principal; Pagado al saldar',()=>{
  const interestOnly=saveAmounts(0,300),partial=saveAmounts(1500,300),full=saveAmounts(10000,300);
  assert.match(context.renderCasaCreditStatusField(interestOnly),/<span>Pendiente<\/span>/);
  assert.match(context.renderCasaCreditStatusField(partial),/<span>Parcial<\/span>/);
  assert.match(context.renderCasaCreditStatusField(full),/<span>Pagado<\/span>/);
});
check('Formulario generado e historial muestran desglose y total no editable',()=>{
  const r=saveAmounts(1500,300);context.appData.casaGastos=[r];const html=context.renderCasaCreditAccounts();
  assert.match(html,/name="principal" min="0"/);assert.match(html,/name="intereses" min="0"/);
  assert.match(html,/name="totalPagado"[^>]*readonly/);
  assert.match(html,/Principal C\$1500 · Intereses C\$300 · Total pagado C\$1800/);
});
check('Flujo de anulación conserva principal e intereses',()=>{
  const r=saveAmounts(1500,300);context.appData.casaGastos=[r];context.saved=null;
  context.annulCasaCreditAbono(r.id,r.abonosCreditoCasa[0].id);
  assert(context.saved);const a=context.saved.abonosCreditoCasa[0];
  assert.equal(a.activo,false);assert.equal(a.principal,1500);assert.equal(a.intereses,300);assert.equal(a.monto,1800);
  assert.equal(context.casaCreditoSaldo(context.saved),10000);
});
for (const name of ['buildCasaCreditReport','renderCasaCreditReport','isCasaCreditAbonoOnlyChange','buildCasaTarjetasSheet','normalizeExcelCierreSnapshotSummary','buildExcelSummarySnapshotPayload','buildResumenEjercicioData','buildCasaExcelFinancialSummary','buildResumenSheet','isCasaGastoVisibleEnCategoria','getCasaGastosForExcel','renderCasaRow']) {
  const start=source.indexOf(`  function ${name}(`), end=source.indexOf('\n  }',start)+4;assert(start>=0,name);
  vm.runInContext(source.slice(start,end),context);
}
Object.assign(context,{
  isDateInResumenRange:(date,range)=>!range||(date>=range.from&&date<=range.to),
  formatDateInput:date=>date.toISOString().slice(0,10),
  isExcelFinanceRecordAtCutoff:(r,cutoff)=>Date.parse(r.createdAt)<=Date.parse(cutoff),
  compareVisualText:(a,b)=>a.localeCompare(b),normalizeNameForCompare:v=>v.toLowerCase(),
  clonePlainObject:(v,f)=>JSON.parse(JSON.stringify(v??f)),normalizeResumenFilters:v=>v,
  formatDateTime:v=>v,
});
for (const name of ['xlsxText','xlsxMoney','xlsxTotalText','xlsxTotalMoney','xlsxTitle','xlsxSubtitle','xlsxDate','xlsxLabel','xlsxNumber']) context[name]=v=>v??0;
context.xlsxHeaderRow=v=>v;
const banks=[{id:'tc',nombre:'Tarjeta Crédito',tipoFondos:'Crédito'},{id:'propia',nombre:'Cuenta propia',tipoFondos:'Propios'}];
const old={...abono,id:'old',fecha:'2026-11-15',monto:1000,createdAt:'2026-11-15T12:00:00Z'};
const payment={...abono,id:'dec',fecha:'2026-12-05',principal:1500,intereses:300,monto:1800,createdAt:'2026-12-05T12:00:00Z'};
const interest={...payment,id:'int',fecha:'2026-12-06',principal:0,intereses:200,monto:200,createdAt:'2026-12-06T12:00:00Z'};
const annulled={...payment,id:'ann',fecha:'2026-12-07',principal:500,intereses:50,monto:550,activo:false,motivoAnulacion:'Error',createdAt:'2026-12-07T12:00:00Z',anuladoAt:'2026-12-09T12:00:00Z'};
const future={...payment,id:'future',fecha:'2027-01-01',principal:200,intereses:20,monto:220,createdAt:'2026-12-10T12:00:00Z'};
const debt={...ledger,fecha:'2026-11-10',createdAt:'2026-11-10T12:00:00Z',abonosCreditoCasa:[old,payment,interest,annulled,future]};
const data={cuentasBancos:banks,casaGastos:[debt]},range={from:'2026-12-01',to:'2026-12-31'};
const report=context.buildCasaCreditReport(data,{range});
check('Reporte separa saldo acumulado de pagos del período',()=>{
  assert.equal(report.principalPendiente,7500);assert.equal(report.principalAbonado,1500);
  assert.equal(report.interesesPagados,500);assert.equal(report.totalPagado,2000);
  assert.equal(report.deudas[0].principalAbonado,2500);assert.equal(report.pagos.length,3);
});
check('Filtros Casa aplican por fecha del abono a compras anteriores',()=>{
  const r=context.buildCasaCreditReport(data,{month:'12',year:'2026',categoriaCasaId:'hogar'});
  assert.equal(r.totalPagado,2000);assert.equal(r.principalPendiente,7300);
  assert.equal(context.buildCasaCreditReport(data,{categoriaCasaId:'otra'}).totalPagado,0);
});
check('Reporte al corte restaura anulaciones posteriores y excluye pagos futuros',()=>{
  const d={...data,excelFinanceCutoffAt:'2026-12-08T23:59:59Z'};
  const r=context.buildCasaCreditReport(d,{range});
  assert.equal(r.saldoHasta,'2026-12-08');assert.equal(r.principalPendiente,7000);
  assert.equal(r.totalPagado,2550);assert.equal(r.interesesPagados,550);assert(r.pagos.find(p=>p.abonoId==='ann').activo);
});
check('Corte excluye pagos fechados después aunque ya estuvieran registrados',()=>{
  const r=context.buildCasaCreditReport({...data,excelFinanceCutoffAt:'2026-12-11T23:59:59Z'},{range});
  assert(!r.pagos.some(p=>p.abonoId==='future'));assert.equal(r.totalPagado,2000);
});
check('Corte excluye pagos registrados tarde aunque la fecha sea anterior',()=>{
  const late={...payment,id:'late',createdAt:'2026-12-12T12:00:00Z'};
  const r=context.buildCasaCreditReport({...data,excelFinanceCutoffAt:'2026-12-11T23:59:59Z',casaGastos:[{...debt,abonosCreditoCasa:[late]}]},{range});
  assert.equal(r.totalPagado,0);assert.equal(r.principalPendiente,10000);
});
check('Reporte conserva anulados sin sumarlos y no modifica registros',()=>{
  const before=JSON.stringify(data);const r=context.buildCasaCreditReport(data,{range});
  assert.equal(r.pagos.find(p=>p.abonoId==='ann').activo,false);assert.equal(JSON.stringify(data),before);
});
check('Movimientos Casa conservan desglose tras normalización y JSON',()=>{
  const cash=context.getCasaCashRecords(data).find(r=>r.id.endsWith(':abono:dec'));
  const r=context.normalizeCasaGastoRecord(JSON.parse(JSON.stringify(cash)));
  assert.equal(r.principalAbonoCasa,1500);assert.equal(r.interesesAbonoCasa,300);assert.equal(r.monto,1800);
});
check('JSON de deuda conserva importes e historial con validación',()=>{
  const r=context.normalizeCasaGastoRecord(JSON.parse(JSON.stringify(debt)));
  assert.equal(r.abonosCreditoCasa[1].intereses,300);assert.equal(context.validateCasaCreditLedger(r,null,data),'');
  assert.equal(r.abonosCreditoCasa[0].principal,undefined);
});
check('Excel Casa usa fecha del pago y total sin duplicarlo',()=>{
  const before=context.appData;context.appData=data;
  const rows=context.getCasaGastosForExcel(range);assert.equal(rows.length,2);
  assert.equal(rows.reduce((sum,r)=>sum+r.monto,0),2000);
  assert.equal(rows.reduce((sum,r)=>sum+r.principalAbonoCasa,0),1500);
  assert.equal(rows.reduce((sum,r)=>sum+r.interesesAbonoCasa,0),500);context.appData=before;
});
check('Nueva hoja Excel incluye deudas, desglose, cuenta, IDs y anulaciones',()=>{
  const sheet=context.buildCasaTarjetasSheet(report);assert.equal(sheet.name,'Tarjetas Casa');
  assert(sheet.rows.some(row=>row[0]==='Total pagado en período'&&row[1]===2000));
  assert(sheet.rows.some(row=>row[9]==='dec'&&row[3]===1500&&row[4]===300&&row[5]===1800));
  assert(sheet.rows.some(row=>row[9]==='ann'&&row[7]==='Anulado'));
});
check('Snapshot nuevo conserva reporte congelado e independiente de datos actuales',()=>{
  const r=context.buildExcelSummarySnapshotPayload({casaTarjetas:report,casaGastosPeriodo:context.getCasaCashRecords(data)});
  assert.equal(r.casaTarjetas.totalPagado,2000);assert.equal(r.casaGastosPeriodo[1].interesesAbonoCasa,300);
  const frozen=JSON.stringify(r.casaTarjetas);context.appData.casaGastos=[];
  const revived=context.normalizeExcelCierreSnapshotSummary(JSON.parse(JSON.stringify(r)));
  assert.equal(JSON.stringify(revived.casaTarjetas),frozen);
});
check('Snapshot anterior no recibe reportes calculados desde datos actuales',()=>{
  const r=context.buildExcelSummarySnapshotPayload({periodLabel:'Histórico',casaResumen:{utilidadKpk:8000,totalGlobalCasa:2000,disponibleDespuesCasa:6000},casaCategoryTotals:[]});
  assert(!Object.hasOwn(r,'casaTarjetas'));assert.equal(r.casaResumen.totalGlobalCasa,2000);
});
const summary={periodLabel:'Diciembre',casaCategoryTotals:[{nombre:'Casa',total:2000}],casaResumen:{utilidadKpk:10000},clientesMora:[],proveedoresMora:[],gastosPorTipo:[],ventaPorSucursal:[],saldosPorProveedor:[],utilidadVentasPeriodo:15000,utilidadComprasPeriodo:3000,utilidadGastosPeriodo:2000};
check('Resumen Excel añade desglose sin alterar utilidad ni total Casa',()=>{
  const oldSheet=context.buildResumenSheet(summary,'Diciembre','2026-12-11');
  const newSheet=context.buildResumenSheet({...summary,casaTarjetas:report},'Diciembre','2026-12-11');
  assert.equal(JSON.stringify(newSheet.rows.slice(0,oldSheet.rows.length)),JSON.stringify(oldSheet.rows));
  assert(newSheet.rows.some(row=>row[0]==='Intereses pagados en período'&&row[1]===500));
});
check('Clasificación de sincronización reconoce primer abono Tarjeta legado',()=>{
  const before=context.appData;context.appData=data;
  assert(context.isCasaCreditAbonoOnlyChange({...ledger,abonosCreditoCasa:[payment]},base));
  assert(!context.isCasaCreditAbonoOnlyChange({...ledger,monto:9999,abonosCreditoCasa:[payment]},base));
  assert(!context.isCasaCreditAbonoOnlyChange({...ledger,abonosCreditoCasa:[payment]},{...base,estadoCreditoCasa:'Pagado'}));
  assert(!context.isCasaCreditAbonoOnlyChange({...ledger,abonosCreditoCasa:[payment]},{...base,financiamiento:{propios:[{cuentaBancoId:'propia',monto:10000}]}}));
  context.appData=before;
});
check('Fila de Casa muestra principal e intereses sin sumar otro gasto',()=>{
  const r=context.getCasaCashRecords(data).find(r=>r.id.endsWith(':abono:dec'));
  const html=context.renderCasaRow(r);assert.match(html,/Principal C\$1500 · Intereses C\$300/);assert.match(html,/C\$1800/);
});
check('Panel Casa muestra los cuatro indicadores',()=>{
  const html=context.renderCasaCreditReport(report);for(const label of ['Principal pendiente actual','Principal abonado en filtro','Intereses pagados en filtro','Total pagado en filtro'])assert(html.includes(label));
});

for (const name of ['getAbonosFondosOperaciones','fondosOperacionKey','getFondosOperaciones','principalRecordMovimientos','getCuentaPrincipalPropios','validatePropiosPrincipal','getCuentaPrincipalSaldo']) {
  const start=source.indexOf(`  function ${name}(`), end=source.indexOf('\n  }',start)+4;
  vm.runInContext(source.slice(start,end),context);
}
context.isCloudDeletedRecord=()=>false;
const control={version:1,saldoInicial:10000,iniciadoAt:'2026-12-01T12:00:00Z',cobrosAnteriores:[],egresosAnteriores:[]};
const ownData={...data,cuentasBancos:[banks[0],{...banks[1],propiosPrincipal:control}],casaGastos:[{...debt,abonosCreditoCasa:[payment,interest,annulled]}]};
check('Saldo propio real descuenta total de pagos, incluidos intereses, una sola vez',()=>{
  const saldo=context.getCuentaPrincipalSaldo(ownData);assert.equal(saldo.error,undefined);assert.equal(saldo.saldo,8000);assert.equal(saldo.utilizado,2000);
  assert.equal(saldo.egresos.length,2);
});
check('Saldo propio real restituye pagos anulados completos',()=>{
  const d={...ownData,casaGastos:[{...debt,abonosCreditoCasa:[{...payment,activo:false},{...interest,activo:false},annulled]}]};
  assert.equal(context.getCuentaPrincipalSaldo(d).saldo,10000);
});
check('Saldo inicial conserva exclusiones anteriores',()=>{
  const d={...ownData,cuentasBancos:[banks[0],{...banks[1],propiosPrincipal:{...control,egresosAnteriores:[`${'casaGastos'}:${debt.id}:abono:dec`]}}]};
  assert.equal(context.getCuentaPrincipalSaldo(d).saldo,9800);
});
check('Datos operativos quedan fuera del nuevo reporte de Casa',()=>{
  const d={...data,ventas:[{monto:999999}],gastos:[{monto:999999}],pagosProveedores:[{montoPagado:999999}]};
  assert.equal(JSON.stringify(context.buildCasaCreditReport(d,{range})),JSON.stringify(report));
});

for (const name of ['stripUndefinedForFirestore','normalizeSessionChangeOperation','buildExcelWorkbookForPeriod']) {
  const start=source.indexOf(`  function ${name}(`), end=source.indexOf('\n  }',start)+4;
  vm.runInContext(source.slice(start,end),context);
}
{
  const start=source.indexOf('    function buildSessionWritePayload('),end=source.indexOf('\n    }',start)+6;
  vm.runInContext(source.slice(start,end),context);
}
check('Preparación local de payload nube conserva principal, intereses e IDs',()=>{
  const result=context.buildSessionWritePayload(debt,context.normalizeCasaGastoRecord,{operation:'abono'},null,{email:'prueba@example.invalid'});
  assert.equal(result.abonosCreditoCasa[1].principal,1500);assert.equal(result.abonosCreditoCasa[1].intereses,300);assert.equal(result.abonosCreditoCasa[1].monto,1800);
  assert.equal(result.abonosCreditoCasa[1].id,'dec');assert.equal(result.abonosCreditoCasa[0].principal,undefined);
  assert.equal(context.validateCasaCreditLedger(result,null,data),'');
});
Object.assign(context,{
  validateExcelManualFileName:()=>({ok:true,fileName:'prueba-local.xlsx'}),
  buildExcelConsultaSummaryForPeriod:()=>({...summary,casaTarjetas:report}),
  buildExcelConsultaSnapshot:(m,y,s)=>({summary:s}),buildClosingTotals:()=>({}),
  getCierreMensualForPeriod:()=>({}),getExcelCierreSnapshotFromRecord:()=>({summary}),
  reviveExcelCierreSummaryFromSnapshot:s=>s.summary,normalizeExcelCierreSnapshotRecord:s=>s,
});
for(const name of ['buildVentasSheet','buildCobrosSheet','buildProveedoresSheet','buildPagosSheet','buildGastosSheet','buildCatalogosSheet'])context[name]=()=>({name,rows:[]});
check('Consulta nueva incorpora hoja Tarjetas Casa',()=>{
  const book=context.buildExcelWorkbookForPeriod('12','2026',{mode:'consulta',fileName:'prueba-local.xlsx'});
  assert(book.sheets.some(sheet=>sheet.name==='Tarjetas Casa'));assert.equal(book.snapshotConsulta.summary.casaTarjetas.totalPagado,2000);
});
check('Reexportar snapshot antiguo no añade hoja ni datos de tarjetas actuales',()=>{
  const book=context.buildExcelWorkbookForPeriod('12','2026',{mode:'cierre',fileName:'prueba-local.xlsx'});
  assert(!book.sheets.some(sheet=>sheet.name==='Tarjetas Casa'));assert(!Object.hasOwn(book.snapshotCierre.summary,'casaTarjetas'));
});
check('Reexportar snapshot nuevo usa su reporte congelado',()=>{
  const frozen={...summary,casaTarjetas:JSON.parse(JSON.stringify(report))};
  context.getExcelCierreSnapshotFromRecord=()=>({summary:frozen});
  context.appData.casaGastos=[];
  const book=context.buildExcelWorkbookForPeriod('12','2026',{mode:'cierre',fileName:'prueba-local.xlsx'});
  const sheet=book.sheets.find(s=>s.name==='Tarjetas Casa');assert(sheet);
  assert(sheet.rows.some(row=>row[0]==='Total pagado en período'&&row[1]===2000));
});

const sw=fs.readFileSync(path.join(root, 'service-worker.js'),'utf8');
check('Manifest, versiones y rutas APP_SHELL válidos',()=>{JSON.parse(fs.readFileSync(path.join(root, 'manifest.webmanifest'),'utf8'));const appVersion=source.match(/const APP_VERSION = '([^']+)'/)[1];const cacheVersion=sw.match(/const CACHE_VERSION = '([^']+)'/)[1];assert.equal(cacheVersion,'v'+appVersion.replace(/[.-]/g,'_'));const shell=sw.match(/const APP_SHELL = (\[[\s\S]*?\]);/)[1];for(const path of vm.runInNewContext(shell)) assert(fs.existsSync(require('node:path').join(root,path)),path);});
console.log(`${checks} comprobaciones aisladas correctas; sin arrancar la aplicación ni acceder a datos o red.`);
