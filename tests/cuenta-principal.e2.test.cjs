'use strict';
// Ejecuta funciones aisladas con datos ficticios. No inicia la SPA ni Firebase.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const source = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
function extract(name) {
  const match = new RegExp(`^  function ${name}\\(`, 'm').exec(source);
  assert(match, name);
  return source.slice(match.index, source.indexOf('\n  }', match.index) + 4);
}
let writes = [], changes = [], failStorage = false, allowed = true;
const context = vm.createContext({
  appData: {}, financieroState: {}, STORAGE_KEY: 'synthetic',
  cleanText: value => String(value ?? '').trim(),
  isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
  nowIso: () => '2026-12-09T12:00:00.000Z',
  roundMoney: value => Math.round((value + Number.EPSILON) * 100) / 100,
  sumMoney: (items, fn) => Math.round(items.reduce((sum, item) => sum + fn(item), 0) * 100) / 100,
  isCloudDeletedRecord: record => !!record._deleted,
  clonePlainObject: value => JSON.parse(JSON.stringify(value)),
  getBankEnabledMethods: () => ['Débito'], normalizeBankType: value => value,
  isPaymentTermsCatalog: () => false,
  generateId: () => { throw Error('No se deben regenerar IDs'); },
  requireRolePermission: () => allowed,
  financieroError: error => { context.error = error; },
  renderRoute: () => {}, canCurrentRole: () => allowed,
  escapeHtml: value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  financieroMoney: value => 'C$ ' + value.toFixed(2), formatDateTime: value => value,
  renderRolePermissionNotice: () => '<p>Sin permiso</p>',
  registerSessionChange: value => changes.push(value),
  FormData: class { constructor(form) { this.form = form; } get(key) { return this.form[key]; } },
  localStorage: { setItem(key, value) { if (failStorage) throw Error('sin espacio'); writes.push([key, value]); } }
});
for (const name of ['bancoCentavos', 'bancoAbonos', 'getAbonosFondosOperaciones', 'principalRecordMovimientos', 'isRepartoSimple', 'isFondosCompartidos', 'fondosOperacionKey', 'getFondosOperaciones',
  'getCuentaPrincipalPropios', 'validatePropiosPrincipal', 'buildPropiosPrincipalInicio',
  'getCuentaPrincipalSaldo', 'saveCuentaPrincipalInicio', 'normalizeCatalogRecord', 'renderCuentaPrincipalPropios', 'renderFinancieroTabs']) vm.runInContext(extract(name), context);
const run = expression => vm.runInContext(expression, context);
const clone = value => JSON.parse(JSON.stringify(value));
const fixture = () => ({ cuentasBancos: [{ id: 'main', nombre: 'BAC C$ Débito KLM', activo: true }, { id: 'card', nombre: 'Otra tarjeta', activo: true }],
  cobros: [{ id: 'old-income', cuentaBancoId: 'main', montoRecibidoReal: 5000 }],
  pagosProveedores: [{ id: 'old-payment', cuentaBancoId: 'main', montoPagado: 4000 }], gastos: [], casaGastos: [] });
let cases = 0;
function test(label, body) { context.appData = fixture(); context.error = ''; context.financieroState = {}; writes = []; changes = []; failStorage = false; allowed = true; body(); cases++; console.log('OK', label); }
const start = (amount = '1000') => run(`saveCuentaPrincipalInicio({saldoInicial:${JSON.stringify(amount)}})`);
const saldo = () => run('getCuentaPrincipalSaldo()');
test('Sin configuración previa no exige clasificar históricos', () => { assert.equal(saldo().pendiente, true); assert.equal(context.appData.cuentasBancos[1].propiosPrincipal, undefined); });
test('Inicializar conserva históricos, IDs y otros bancos', () => { const before = clone(context.appData); start(); assert.equal(saldo().saldo, 1000); assert.deepEqual(clone(context.appData.cobros), before.cobros); assert.deepEqual(clone(context.appData.pagosProveedores), before.pagosProveedores); assert.deepEqual(clone(context.appData.cuentasBancos[1]), before.cuentasBancos[1]); assert.equal(changes[0].sourceModule, 'cuentasBancos'); assert.equal(writes.length, 1); });
test('Cero es un saldo inicial válido', () => { start('0'); assert.equal(saldo().saldo, 0); });
test('Rechaza vacío, negativo, decimales extra y no finitos', () => { for (const amount of ['', '-1', '1.001', 'Infinity', 'abc']) { start(amount); assert.equal(saldo().pendiente, true); } assert.equal(writes.length, 0); });
test('El saldo inicial no se sobrescribe', () => { start(); start('9000'); assert.equal(saldo().saldo, 1000); assert.equal(writes.length, 1); });
test('Fallo al persistir no cambia memoria ni registra éxito', () => { const before = clone(context.appData); failStorage = true; start(); assert.deepEqual(clone(context.appData), before); assert.equal(changes.length, 0); assert.match(context.error, /No se pudo guardar/); });
test('Permisos impiden registrar saldo', () => { allowed = false; start(); assert.equal(writes.length, 0); });
test('Suma dinero recibido, sin añadir retenciones ni monto aplicado', () => { start(); context.appData.cobros.push({ id: 'new', cuentaBancoId: 'main', montoRecibidoReal: 980, montoAplicadoOC: 1000, retencionMonto: 20 }); assert.equal(saldo().saldo, 1980); });
test('Ignora cobros de otra cuenta, anulados y eliminados', () => { start(); context.appData.cobros.push(...[{ cuentaBancoId: 'card' }, { cuentaBancoId: 'main', activo: false }, { cuentaBancoId: 'main', _deleted: true }].map((r, i) => ({ id: 'new' + i, montoRecibidoReal: 500, ...r }))); assert.equal(saldo().saldo, 1000); });
test('Nuevos cobros con fecha anterior también cuentan', () => { start(); context.appData.cobros.push({ id: 'backdate', cuentaBancoId: 'main', fechaCobro: '2026-01-01', montoRecibidoReal: 100 }); assert.equal(saldo().saldo, 1100); });
test('Edición y anulación de cobros nuevos recalculan sin doble ingreso', () => { start(); const receipt = { id: 'new', cuentaBancoId: 'main', montoRecibidoReal: 250 }; context.appData.cobros.push(receipt); assert.equal(saldo().saldo, 1250); receipt.montoRecibidoReal = 300; assert.equal(saldo().saldo, 1300); receipt.activo = false; assert.equal(saldo().saldo, 1000); });
test('No recalcula movimientos anteriores al registro inicial', () => { start(); context.appData.cobros[0].montoRecibidoReal = 99999; context.appData.pagosProveedores[0].activo = false; assert.equal(saldo().saldo, 1000); });
test('Resta solo parte propia: pagos, gastos y Casa', () => { start(); context.appData.pagosProveedores.push({ id: 'new', cuentaBancoId: 'main', montoPagado: 300, financiamiento: { version: 4, montoFinanciero: 200 } }); context.appData.gastos.push({ id: 'new', cuentaBancoId: 'main', monto: 150, financiamiento: { origen: 'mixto', montoPrestamo: 50 } }); context.appData.casaGastos.push({ id: 'new', cuentaBancoId: 'main', monto: 100 }); assert.equal(saldo().utilizado, 300); assert.equal(saldo().saldo, 700); });
test('No resta fondos financieros ni egresos de otras cuentas', () => { start(); context.appData.gastos.push({ id: 'loan', cuentaBancoId: 'main', monto: 250, financiamiento: { origen: 'prestamo', montoPrestamo: 250 } }, { id: 'card', cuentaBancoId: 'card', monto: 500 }); assert.equal(saldo().saldo, 1000); });
test('Casa pendiente y anulaciones no consumen saldo', () => { start(); context.appData.casaGastos.push({ id: 'pending', cuentaBancoId: 'main', monto: 400, estadoCreditoCasa: 'Pendiente' }); const expense = { id: 'new', cuentaBancoId: 'main', monto: 100 }; context.appData.gastos.push(expense); assert.equal(saldo().saldo, 900); expense.activo = false; assert.equal(saldo().saldo, 1000); });
test('No oculta saldos negativos', () => { start('10'); context.appData.gastos.push({ id: 'new', cuentaBancoId: 'main', monto: 11 }); assert.equal(saldo().saldo, -1); });
test('Configuración persiste en normalización y JSON sin compartir referencias', () => { start(); const bank = context.appData.cuentasBancos[0]; context.input = bank; const normalized = run("normalizeCatalogRecord(input, {id:'cuentasBancos',fields:[{name:'metodosHabilitados'}]})"); assert.deepEqual(clone(normalized.propiosPrincipal), clone(bank.propiosPrincipal)); assert.notEqual(normalized.propiosPrincipal, bank.propiosPrincipal); const restored = JSON.parse(writes[0][1]); assert.equal(restored.cuentasBancos[0].propiosPrincipal.saldoInicial, 1000); });
test('Identidad se conserva por ID aunque cambie el nombre', () => { start(); context.appData.cuentasBancos[0].nombre = 'Principal renombrada'; assert.equal(saldo().bank.id, 'main'); assert.equal(saldo().saldo, 1000); });
test('Duplicidad y control inválido se muestran como error', () => { context.appData.cuentasBancos.push({ id: 'duplicate', nombre: 'BAC C$ Débito KLM' }); assert(saldo().error); context.appData = fixture(); start(); context.appData.cuentasBancos[0].propiosPrincipal.saldoInicial = -1; assert(saldo().error); });
test('Pantalla ofrece inicio una sola vez y mantiene visible el canal de errores', () => { let html = run('renderCuentaPrincipalPropios()'); assert.match(html, /data-principal-propios-form/); assert.match(html, /data-financiero-message/); start(); html = run('renderCuentaPrincipalPropios()'); assert.doesNotMatch(html, /data-principal-propios-form/); assert.match(html, /Saldo propio actual/); assert.match(html, /C\$ 1000.00/); });
test('Pantalla respeta permisos y escapa nombres de cuentas', () => { allowed = false; assert.doesNotMatch(run('renderCuentaPrincipalPropios()'), /data-principal-propios-form/); allowed = true; start(); context.appData.cuentasBancos[0].nombre = '<script>bad</script>'; assert.doesNotMatch(run('renderCuentaPrincipalPropios()'), /<script>/); });
test('Un crédito Casa pendiente al iniciar se descuenta al pagarlo', () => { const credit = {id:'credit',cuentaBancoId:'main',monto:400,estadoCreditoCasa:'Pendiente'}; context.appData.casaGastos.push(credit); start(); assert.equal(saldo().saldo,1000); credit.estadoCreditoCasa='Pagado'; assert.equal(saldo().saldo,600); });
console.log(`${cases} casos E2 aprobados. Sin red ni datos reales.`);
