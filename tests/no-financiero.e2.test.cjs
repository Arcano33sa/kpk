'use strict';
// Datos ficticios; no ejecuta el arranque de la aplicación ni usa red.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
function extract(name) { const match = new RegExp(`^  function ${name}\\(`, 'm').exec(source); assert(match, name); return source.slice(match.index, source.indexOf('\n  }', match.index) + 4); }
const clone = value => JSON.parse(JSON.stringify(value));
const context = vm.createContext({
  appData: {}, financieroState: {},
  getCasaCashRecords: data => data.casaGastos || [],
  cleanText: value => String(value ?? '').trim(),
  isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
  roundMoney: value => Math.round((value + Number.EPSILON) * 100) / 100,
  sumMoney: (items, fn) => Math.round(items.reduce((sum, item) => sum + fn(item), 0) * 100) / 100,
  parseMoney: value => Number(value), normalizeBankType: value => value || '',
  toDateInputValue: value => value, todayInputValue: () => '2026-12-09',
  generateId: () => { throw Error('No se deben cambiar IDs'); },
  outgoingPaymentMethodAllowed: () => true,
  nowIso: () => '2026-12-09T12:00:00.000Z',
  bancoFechaValida: value => /^\d{4}-\d{2}-\d{2}$/.test(value),
  isCloudDeletedRecord: record => !!record._deleted,
  ingresoFinancieroNeto: record => record.ventaBruta - record.costo,
  isWorkPeriodClosed: () => false,
  getCanonicalBankId: value => value,
  escapeHtml: value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  financieroMoney: (value, currency) => `${currency} ${value.toFixed(2)}`,
  getBankAccountDisplayName: id => context.appData.cuentasBancos.find(bank => bank.id === id)?.nombre || id,
  buildFinancieroDisponibleCuentaGroups: () => [{ cuentaBancoId: 'fin', cuentaNombre: 'BAC US$ Débito KLM', moneda: 'NIO', disponible: 12000 }],
  isCasaCreditPaymentMethod: id => id === 'credit',
  normalizeCasaCreditStatus: (value, fallback) => value || fallback,
  FormData: class { constructor(form) { this.fields = form.fields; } get(key) { return this.fields[key] ?? null; } },
});
for (const name of ['bancoCentavos','bancoAbonos','getAbonosFondosOperaciones','principalRecordMovimientos','isFondosCompartidos','isRepartoSimple','fondosOperacionKey','getFondosOperaciones','getFondosPartes',
  'getFuenteFinanciera','fondosReservaKey','getFondosAplicacionesSnapshot','getFuenteFinancieraFondos','parseFondosSeleccion','fondosSeleccion',
  'buildFondosCompartidos','buildRepartoSimple','validateRepartoSimple','validateFondosCompartidos',
  'getCuentaPrincipalPropios','validatePropiosPrincipal','buildPropiosPrincipalInicio','getCuentaPrincipalSaldo',
  'fondosControlFields','normalizePagoProveedorRecord','normalizeGastoRecord','normalizeCasaGastoRecord','validateBankForPaymentMethod','setupPaymentBankField','repartoSimpleBankFields','normalizeFinanciamientoPago','renderRepartoPropioRow','renderRepartoSimple','readRepartoSimpleForm']) vm.runInContext(extract(name), context);
const run = code => vm.runInContext(code, context);
const fixture = () => ({ cuentasBancos: [{ id:'main', nombre:'BAC C$ Débito KLM', activo:true }, { id:'fin', nombre:'BAC US$ Débito KLM', activo:true }, { id:'card',nombre:'Tarjeta crédito',activo:true }],
  prestamosFinancieros:[{ id:'loan',cuentaBancoId:'fin',moneda:'NIO',netoRecibido:12000,activo:true,fechaDesembolso:'2026-12-01' }],
  ingresosFinancieros:[], tiposCambioFinancieros:[], pagosProveedores:[], gastos:[], casaGastos:[], cobros:[] });
const own = (id, monto = '', modo = 'parcial') => ({ cuentaBancoId:id, monto, modo });
function plan(total=20000, rows=[own('main','','resto')], selected=run("fondosSeleccion('cuenta','fin','NIO')"), original=null, exclude='') {
  context.input = {total,rows,selected,original,exclude}; return run("buildRepartoSimple(input.total,'2026-12-09',input.selected,input.rows,input.exclude,input.original)");
}
function init(amount=10000) { context.initial = amount; run('appData.cuentasBancos[0].propiosPrincipal=buildPropiosPrincipalInicio(initial)'); }
function validate(funding, total=20000, collection='pagosProveedores', extra={}) { context.operation={ id:'payment',financiamiento:funding,montoPagado:total,fechaPago:'2026-12-09',...extra };context.collection=collection; return run('validateFondosCompartidos(operation,collection)'); }
let count=0;
function test(label, body) { context.appData=fixture();body();count++;console.log('OK',label); }


for (const name of ['validateFinanciamientoPago','renderOrigenFondos','formatOrigenFondos','buildAutoPagoCompraContado']) vm.runInContext(extract(name),context);
function formFor(fields, original=null, operativo=true) {
 const block={dataset:{fundingOperativo:operativo?'true':'',fundingOriginal:JSON.stringify(original)},querySelectorAll:()=>[]};
 return {fields,matches:()=>false,querySelector:selector=>selector==='[data-funding-simple]'?block:null};
}
function read(fields, original=null) { context.form=formFor(fields,original);return run('readRepartoSimpleForm(form,20000)'); }
const fields={fechaPago:'2026-12-09',fondosFinancieroCuenta:''};
test('9/12 sin Financiero: no exige reparto ni consulta saldo principal',()=>{
 const principal=context.getCuentaPrincipalSaldo;
 context.getCuentaPrincipalSaldo=()=>{throw Error('No debe consultar saldo');};
 const f=read(fields); assert.equal(f.error,undefined);assert.equal(f.usaFinanciero,false);
 assert.equal(f.repartoSimple,undefined); assert.equal(f.propios,undefined);
 context.payment={id:'payment',montoPagado:20000,financiamiento:f};
 assert.equal(run('validateFinanciamientoPago(payment)'), '');
 context.getCuentaPrincipalSaldo=principal;
});
test('Compra usa fechaCompra y conserva la elección al volver a leer',()=>{
 const f=read({fechaCompra:'2026-12-09',fondosFinancieroCuenta:''});
 assert.equal(f.error,undefined);assert.deepEqual(clone(read(fields,clone(f))),clone(f));
});
test('Importes y fechas inválidos siguen rechazados',()=>{
 context.form=formFor({...fields,fechaPago:'invalida'});
 assert(run('readRepartoSimpleForm(form,20000)').error);
 context.form=formFor(fields);
 for(const total of [0,-1,NaN,20000.001]){context.total=total;assert(run('readRepartoSimpleForm(form,total)').error);}
});
test('Nuevas compras y pagos no preseleccionan fondos disponibles',()=>{
 for(const collection of ['comprasProveedores','pagosProveedores']){
  context.collection=collection;
  const html=run("renderOrigenFondos(null,'',false,collection)");
  const select=html.split('name="fondosFinancieroCuenta">')[1].split('</select>')[0];
  assert(select.includes('<option value="" selected>No usar Financiero</option>'));
  assert.equal((select.match(/ selected/g)||[]).length,1);
 }
});
test('Editar vuelve al selector simple y muestra No usar Financiero',()=>{
 context.f=read(fields);
 assert(run("renderOrigenFondos(f,'payment',false,'pagosProveedores')").includes('data-funding-operativo="true"'));
 assert.equal(run('formatOrigenFondos({financiamiento:f})'),'No usar Financiero');
});
test('Sin Financiero conserva BAC y exige cuenta compatible con el método',()=>{
 context.getBankTypeForPaymentMethod=()=> 'Débito';
 context.getSelectableBankRecordsByType=()=>[{id:'main'}];
 context.getBankEmptyMessage=()=> 'Sin bancos';
 context.record={id:'payment',montoPagado:20000,metodoPagoId:'debit',cuentaBancoId:'main',cuentaBancoNombre:'BAC C$ Débito KLM',financiamiento:read(fields)};
 const normalized=run('normalizePagoProveedorRecord(record)');assert.equal(normalized.cuentaBancoId,'main');
 assert.equal(run('validateBankForPaymentMethod(record)'),'');
 context.record.cuentaBancoId='';assert.match(run('validateBankForPaymentMethod(record)'),/Selecciona un banco/);
});
test('Efectivo no requiere banco y no inventa uno',()=>{
 context.getBankTypeForPaymentMethod=()=>'';
 context.record={id:'cash',montoPagado:20000,financiamiento:read(fields)};
 assert.equal(run('validateBankForPaymentMethod(record)'),'');
 assert.equal(run('normalizePagoProveedorRecord(record).cuentaBancoId'),'');
});
test('Financiero seleccionado conserva reparto y validaciones',()=>{
 context.form=formFor({...fields,fondosFinancieroCuenta:run("fondosSeleccion('cuenta','fin','NIO')")});
 assert.match(run('readRepartoSimpleForm(form,20000)').error,/cuenta propia/);
 const f=plan(20000,[own('main','','resto')]);
 context.record={id:'payment',montoPagado:20000,financiamiento:f};
 assert.match(run('validateFinanciamientoPago(record)'),/saldo propio inicial/);
});
context.normalizeCompraProveedorRecord=record=>record;
context.getCatalogRecordById=(collection,id)=>collection==='cuentasBancos'&&id==='main'?{id:'main',nombre:'BAC C$ Débito KLM',tipo:'Débito'}:null;
context.findPaymentMethodByValue=()=>null;
context.calculateManualPagadoForCompra=()=>0;
test('Pago automático del 9/12 mantiene BAC, monto, fecha y elección sin reparto',()=>{
 context.getBankTypeForPaymentMethod=()=> 'Débito';
 context.compra={id:'purchase',activo:true,totalCompra:20000,fechaCompra:'2026-12-09',bancoPagoContadoId:'main',financiamientoContado:read(fields)};
 context.previous={id:'payment'};
 const payment=run('buildAutoPagoCompraContado(compra,previous)');
 assert.equal(payment.id,'payment');assert.equal(payment.compraProveedorId,'purchase');
 assert.equal(payment.fechaPago,'2026-12-09');assert.equal(payment.montoPagado,20000);
 assert.equal(payment.cuentaBancoId,'main');assert.equal(payment.financiamiento.usaFinanciero,false);
 assert.equal(payment.financiamiento.propios,undefined);
});
test('El selector de banco se reactiva y cambia al elegir Financiero',()=>{
 let onFunding; const classes=new Set(['is-hidden']);
 const option={value:'main',hidden:false,disabled:false};
 const bank={value:'main',dataset:{},options:[option],selectedOptions:[option],required:false,disabled:true};
 const funding={value:'',addEventListener:(_,fn)=>{onFunding=fn;}};
 const map={'[data-payment-method-select]':{value:'debit',addEventListener:()=>{}},'[data-bank-field]':{dataset:{},classList:{add:x=>classes.add(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)}},'[data-bank-select]':bank,'[data-funding-simple]':{dataset:{fundingOperativo:'true'}},'[name="fondosFinancieroCuenta"]':funding};
 context.bankOptionMatchesMethod=()=>true;
 context.form={querySelector:selector=>map[selector]||null,matches:()=>false};
 run('setupPaymentBankField(form)'); assert.equal(bank.disabled,false);assert.equal(bank.required,true);assert(!classes.has('is-hidden'));
 funding.value='financial';onFunding();assert.equal(bank.disabled,true);assert(classes.has('is-hidden'));
 funding.value='';onFunding();assert.equal(bank.disabled,false);assert.equal(bank.value,'main');
});
test('Gastos y Casa conservan su selección previa y el Financiero guardado se respeta',()=>{
 for(const collection of ['gastos','casaGastos']){
  context.collection=collection;
  const html=run("renderRepartoSimple(null,'',false,collection)");
  assert(!html.includes('data-funding-operativo="true"'));
  const select=html.split('name="fondosFinancieroCuenta">')[1].split('</select>')[0];
  assert(!select.includes('<option value="" selected>'));
 }
 context.f=plan(10000,[]);
 const html=run("renderRepartoSimple(f,'payment',false,'pagosProveedores')");
 assert(!html.includes('<option value="" selected>'));
});
console.log(`${count} casos E2 aprobados. Sin red ni datos reales.`);
