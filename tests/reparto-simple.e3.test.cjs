'use strict';
// Datos ficticios; no ejecuta el arranque de la aplicación ni usa red.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
function extract(name) { const match = new RegExp(`^  function ${name}\\(`, 'm').exec(source); assert(match, name); return source.slice(match.index, source.indexOf('\n  }', match.index) + 4); }
const clone = value => JSON.parse(JSON.stringify(value));
const context = vm.createContext({
  appData: {}, financieroState: {},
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
test('Prioridad: 12k Financiero y 8k propios en otra cuenta',()=>{init();const f=plan();assert.equal(f.error,undefined);assert.equal(f.montoFinanciero,12000);assert.deepEqual(clone(f.propios),[{cuentaBancoId:'main',monto:8000}]);assert.equal(validate(f),'');});
test('Financiero suficiente cubre todo, sin pedir cuentas propias',()=>{const f=plan(10000,[]);assert.equal(f.origen,'financiero');assert.equal(f.montoFinanciero,10000);assert.equal(f.propios.length,0);assert.equal(validate(f,10000),'');});
test('Dos propias aportan montos individuales que suman el resto',()=>{init();const f=plan(20000,[own('main','3000'),own('card','5000')]);assert.equal(f.error,undefined);assert.equal(validate(f),'');});
test('Una propia parcial solo pasa si cubre exactamente el resto',()=>{assert.equal(plan(20000,[own('card','8000')]).error,undefined);assert.match(plan(20000,[own('card','1000')]).error,/coincidir/);});
test('Rechaza faltantes y excesos',()=>{for(const amount of ['7999.99','8000.01'])assert.match(plan(20000,[own('card',amount)]).error,/coincidir/);});
test('Rechaza cuentas duplicadas, filas vacías y montos inválidos',()=>{assert(plan(20000,[own('card','4000'),own('card','4000')]).error);assert(plan(20000,[own('card','8000'),own('','')]).error);for(const value of ['-8000','NaN','8000.001',''])assert(plan(20000,[own('card',value)]).error);});
test('Con múltiples propias se exige Parcial',()=>{assert.match(plan(20000,[own('main','','resto'),own('card','100')]).error,/Parcial/);});
test('No usar Financiero permite varias propias sin tocar préstamos',()=>{init(20000);const f=plan(20000,[own('main','15000'),own('card','5000')],'');assert.equal(f.origen,'propios');assert.equal(validate(f),'');assert.equal(context.appData.prestamosFinancieros[0].fondosAplicaciones,undefined);});
test('Otras tarjetas no requieren saldo inicial',()=>{const f=plan(20000,[own('card','','resto')]);assert.equal(validate(f),'');});
test('Principal exige inicio y saldo suficiente',()=>{const f=plan();assert.match(validate(f),/saldo propio inicial/);init(7999);assert.match(validate(f),/supera/);init(8000);assert.equal(validate(f),'');});
test('Débito principal usa reparto aunque Financiero sea otra cuenta',()=>{init();const f=plan(20000,[own('main','3000'),own('card','5000')]);context.appData.pagosProveedores.push({id:'payment',montoPagado:20000,fechaPago:'2026-12-09',cuentaBancoId:'fin',financiamiento:f});assert.equal(run('getCuentaPrincipalSaldo().saldo'),7000);assert.equal(validate(f),'');context.appData.pagosProveedores[0].activo=false;assert.equal(run('getCuentaPrincipalSaldo().saldo'),10000);});
test('Gastos y Casa comparten el validador del reparto',()=>{init();const f=plan();assert.equal(validate(f,20000,'gastos'),'');assert.equal(validate(f,20000,'casaGastos'),'');assert.match(validate(f,20000,'casaGastos',{estadoCreditoCasa:'Pendiente'}),/todavía no utiliza/);});
test('Desembolsos posteriores y fuentes anuladas no se consumen',()=>{context.appData.prestamosFinancieros[0].fechaDesembolso='2026-12-10';assert(plan().error);context.appData.prestamosFinancieros[0].fechaDesembolso='2026-12-01';context.appData.prestamosFinancieros[0].activo=false;assert(plan().error);});
test('Resta consumo ya reservado; editar excluye su propia reserva',()=>{const f=plan();context.appData.pagosProveedores.push({id:'payment',montoPagado:20000,financiamiento:f});const other=plan(20000,[own('card','','resto')]);assert.equal(other.montoFinanciero,undefined);const edit=plan(20000,[own('card','','resto')],f.seleccion,f,'pagosProveedores:payment');assert.equal(edit.montoFinanciero,12000);});
test('USD: convierte Financiero y conserva aportes en C$',()=>{context.appData.prestamosFinancieros[0].moneda='USD';context.appData.prestamosFinancieros[0].netoRecibido=300;context.appData.tiposCambioFinancieros.push({id:'rate',bancoId:'fin',bancoNombre:'BAC US$',fecha:'2026-12-01',compra:36.5,version:1,activo:true});const f=plan(20000,[own('card','','resto')],run("fondosSeleccion('cuenta','fin','USD')"));assert.equal(f.montoFinanciero,10950);assert.equal(f.conversion.montoOrigen,300);assert.equal(f.propios[0].monto,9050);assert.equal(validate(f),'');});
test('Editar USD conserva el cambio original',()=>{context.appData.prestamosFinancieros[0].moneda='USD';context.appData.prestamosFinancieros[0].netoRecibido=300;context.appData.tiposCambioFinancieros.push({id:'rate',bancoId:'fin',bancoNombre:'BAC',fecha:'2026-12-01',compra:36.5,version:1});const selected=run("fondosSeleccion('cuenta','fin','USD')");const f=plan(20000,[own('card','','resto')],selected);context.appData.tiposCambioFinancieros[0].compra=40;const edit=plan(20000,[own('card','','resto')],selected,f);assert.equal(edit.conversion.tasa,36.5);assert.equal(edit.montoFinanciero,10950);});
test('USD sin tasa no crea reparto',()=>{context.appData.prestamosFinancieros[0].moneda='USD';assert.match(plan(20000,[own('card','','resto')],run("fondosSeleccion('cuenta','fin','USD')")).error,/tipo de cambio/);});
test('Normalización y JSON preservan aportes y errores',()=>{context.funding=plan(20000,[own('card','','resto')],'');const normalized=run('normalizeFinanciamientoPago(funding)');assert.deepEqual(clone(normalized.propios),clone(context.funding.propios));assert.notEqual(normalized.propios,context.funding.propios);context.funding=plan(20000,[],'');assert(run('normalizeFinanciamientoPago(funding).error'));});
test('Identifica la cuenta representativa sin exigir coincidencia de orígenes',()=>{context.funding=plan();assert.equal(run('repartoSimpleBankFields(funding).cuentaBancoId'),'fin');context.funding=plan(20000,[own('card','','resto')],'');assert.equal(run('repartoSimpleBankFields(funding).cuentaBancoId'),'card');});
test('Pantalla ofrece Financiero primero, Todo el resto, Parcial y varias cuentas',()=>{const html=run("renderRepartoSimple(null,'',false,'gastos')");assert(html.indexOf('1. Financiero')<html.indexOf('2. Recursos propios'));for(const label of ['Todo el resto','Parcial','Agregar otra cuenta propia','data-simple-preview'])assert(html.includes(label));assert(!html.includes('saldo inicial</'));});
test('Casa pendiente se registra sin utilizar dinero',()=>{context.form={fields:{metodoPagoId:'credit',estadoCreditoCasa:'Pendiente'},matches:selector=>selector==='[data-casa-form]',querySelector:()=>({dataset:{fundingOriginal:'null'}})};const f=run('readRepartoSimpleForm(form,20000)');assert.equal(f.propios.length,0);assert.equal(validate(f,20000,'casaGastos',{estadoCreditoCasa:'Pendiente'}),'');});
test('Los tres normalizadores conservan aportes y origen representativo',()=>{context.record={id:'same-id',monto:20000,montoPagado:20000,financiamiento:plan(20000,[own('card','','resto')])};for(const name of ['normalizePagoProveedorRecord','normalizeGastoRecord','normalizeCasaGastoRecord']){const result=run(name+'(record)');assert.equal(result.id,'same-id');assert.equal(result.cuentaBancoId,'fin');assert.equal(result.financiamiento.propios[0].monto,8000);assert.equal(run('validateBankForPaymentMethod(record)'), '');}});
test('Efectivo sigue disponible sin crear una cuenta bancaria ficticia',()=>{const f=plan(20000,[own('efectivo:','','resto')],'');assert.equal(f.error,undefined);assert.equal(f.propios[0].tipo,'efectivo');assert.equal(f.propios[0].cuentaBancoId,'');assert.equal(validate(f),'');});
test('El selector antiguo queda oculto y no exige una cuenta adicional',()=>{const classes=[];const method={addEventListener:(_,fn)=>{context.resync=fn;}};const bankField={classList:{add:value=>classes.push(value)}};const bankSelect={required:true,disabled:false};context.form={querySelector:selector=>({'[data-payment-method-select]':method,'[data-bank-field]':bankField,'[data-bank-select]':bankSelect,'[data-funding-simple]':{}}[selector]||null)};run('setupPaymentBankField(form)');assert.equal(bankSelect.required,false);assert.equal(bankSelect.disabled,true);assert(classes.includes('is-hidden'));context.resync();assert.equal(bankSelect.disabled,true);});
console.log(`${count} casos E3 aprobados. Sin red ni datos reales.`);
