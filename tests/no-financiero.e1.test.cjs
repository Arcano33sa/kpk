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

test('Elección explícita sin Financiero persiste tras JSON y normalización',()=>{
 const f=plan(20000,[own('card','','resto')],'');
 assert.equal(f.error,undefined); assert.equal(f.usaFinanciero,false);
 context.record={id:'payment',montoPagado:20000,financiamiento:clone(f)};
 const saved=run('normalizePagoProveedorRecord(record)');
 assert.equal(saved.financiamiento.usaFinanciero,false);
 context.saved=saved.financiamiento;
 assert(!run("renderRepartoSimple(saved,'payment',false,'pagosProveedores')").match(/<option value="cuenta:[^"]*" selected/));
});
test('Financiero y mixto conservan elección positiva',()=>{
 for(const total of [10000,20000]){
  const f=plan(total,[own('card','','resto')]); context.f=f;
  assert.equal(f.usaFinanciero,true);
  assert.equal(run('normalizeFinanciamientoPago(f)').usaFinanciero,true);
 }
});
test('Los históricos no reciben marca por normalizarlos',()=>{
 for(const f of [{origen:'sin_clasificar'},{origen:'propios'}, {repartoSimple:1,origen:'propios',propios:[{cuentaBancoId:'card',monto:10}]}]){
  context.f=f; assert.equal(Object.hasOwn(run('normalizeFinanciamientoPago(f)'),'usaFinanciero'),false);
 }
});
test('Cambiar la elección reconstruye la marca sin conservar la anterior',()=>{
 const previous=plan(20000,[own('card','','resto')]);
 const next=plan(20000,[own('card','','resto')],'',previous);
 assert.equal(next.usaFinanciero,false); assert.equal(next.fuentes,undefined);
 assert.equal(plan(20000,[own('card','','resto')],run("fondosSeleccion('cuenta','fin','NIO')"),next).usaFinanciero,true);
});
// La compra ya se normaliza antes de generar su pago; se aísla ese contrato.
context.normalizeCompraProveedorRecord=record=>record;
context.getCatalogRecordById=()=>null;
context.findPaymentMethodByValue=()=>null;
context.getBankTypeForPaymentMethod=()=>'';
context.calculateManualPagadoForCompra=()=>0;
vm.runInContext(extract('buildAutoPagoCompraContado'),context);
test('Compra y pago automático comparten la elección, sin heredar fondos anteriores',()=>{
 const f=plan(20000,[own('card','','resto')],'');
 context.compra={id:'purchase',activo:true,totalCompra:20000,fechaCompra:'2026-12-09',financiamientoContado:f};
 context.previous={id:'payment',financiamiento:plan()};
 const payment=run('buildAutoPagoCompraContado(compra,previous)');
 assert.equal(payment.id,'payment'); assert.equal(payment.compraProveedorId,'purchase');
 assert.equal(payment.fechaPago,'2026-12-09'); assert.equal(payment.montoPagado,20000);
 assert.deepEqual(clone(payment.financiamiento),clone(f));
});
console.log(`${count} casos E1 aprobados. Sin red ni datos reales.`);
