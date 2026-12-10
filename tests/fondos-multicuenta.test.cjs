// Pruebas locales aisladas. No ejecutan el arranque de la aplicación ni acceden a datos o red.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8');
function fn(name) {
  const start = source.indexOf(`  function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n  function ', start + 1));
}
const context = vm.createContext({
  isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
  bancoFechaValida: value => /^\d{4}-\d{2}-\d{2}$/.test(value || ''),
  cleanText: value => String(value ?? '').trim(),
  roundMoney: value => Math.round((value + Number.EPSILON) * 100) / 100,
  sumMoney: (list, get) => Math.round(list.reduce((sum, item) => sum + get(item), 0) * 100) / 100,
  isCloudDeletedRecord: record => record._deleted === true,
  paymentMethodRequiresBank: () => true,
  financieroMoney: (amount, currency) => `${currency} ${amount}`,
  ingresoFinancieroNeto: record => record.ventaBruta - record.costo,
  isWorkPeriodClosed: () => false,
  todayInputValue: () => '2026-12-09',
  escapeHtml: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  formatDate: value => value
});
for (const name of ['isFondosCompartidos', 'isFondosMulticuenta', 'fondosMulticuentaCuentaFields', 'fondosSinOperacion', 'validatePropiosMulticuentaConsumidos', 'fondosOperacionKey', 'getFondosOperaciones', 'getFondosPartes', 'getFuenteFinanciera', 'fondosReservaKey', 'getFuenteFinancieraFondos', 'getCanonicalBankId', 'bankConsolidationSignature', 'fondosCuentaMoneyValido', 'validateFondosCuentaInicio', 'getControlFondosCuentas', 'buildFondosMulticuenta', 'validateFondosMulticuenta', 'clonePlainObject', 'normalizeFinanciamientoPago', 'renderFondosMulticuentaPreview', 'formatFondosCompartidos', 'getFondosAuditParts']) vm.runInContext(fn(name), context);
const bank = (id, currency, own = 0) => ({ id, nombre: id, activo: true, fondosCuenta: { version: 1, moneda: currency, saldoPropioInicial: own, fechaCorte: '2026-12-01', createdAt: '2026-12-02T12:00:00Z' } });
const loan = (id, cuentaBancoId, moneda, netoRecibido) => ({ id, cuentaBancoId, moneda, netoRecibido, activo: true, fechaDesembolso: '2026-12-02' });
const initial = () => ({ cuentasBancos: [bank('propia', 'NIO', 5000), bank('usd', 'USD'), bank('otra', 'NIO', 3000)], prestamosFinancieros: [loan('l1', 'usd', 'USD', 300)], ingresosFinancieros: [], cobros: [], gastos: [], casaGastos: [], pagosProveedores: [], tiposCambioFinancieros: [{ id: 'fx1', bancoId: 'usd', bancoNombre: 'usd', fecha: '2026-12-02', version: 1, compra: 40, activo: true }] });
const build = (data, ids = ['propia', 'usd', 'otra'], amount = 20000, date = '2026-12-09', exclude = '', original = null) => context.buildFondosMulticuenta(ids, amount, date, exclude, original, data);
const operation = plan => ({ id: 'p1', fechaPago: plan.fechaOperacion, montoPagado: plan.montoFinanciero + plan.montoPropio, activo: true, financiamiento: plan });
const valid = (data, plan, options) => context.validateFondosMulticuenta(operation(plan), 'pagosProveedores', data, options);
let count = 0;
function test(name, run) { run(); count++; process.stdout.write(`OK ${name}\n`); }
test('prioridad financiera global y reparto 12000 + 5000 + 3000 en tres cuentas', () => {
  const data = initial(), before = JSON.stringify(data), plan = build(data);
  assert.equal(plan.error, undefined); assert.equal(plan.montoFinanciero, 12000); assert.equal(plan.montoPropio, 8000);
  assert.deepEqual(Array.from(plan.aportes, part => part.cuentaBancoId), ['usd', 'propia', 'otra']);
  assert.deepEqual(Array.from(plan.aportes, part => part.monto), [300, 5000, 3000]);
  assert.equal(valid(data, plan), ''); assert.equal(JSON.stringify(data), before);
});
test('respeta el orden de las cuentas dentro de propios', () => {
  const plan = build(initial(), ['otra', 'usd', 'propia'], 16000);
  assert.deepEqual(Array.from(plan.aportes, part => part.montoNio), [12000, 3000, 1000]);
});
test('todo financiero o todo propio son válidos sin pedir importes manuales', () => {
  const data = initial(), financed = build(data, ['usd', 'propia'], 10000), own = build(data, ['propia', 'otra'], 7000);
  assert.equal(financed.montoPropio, 0); assert.equal(own.montoFinanciero, 0);
  assert.equal(valid(data, financed), ''); assert.equal(valid(data, own), '');
});
test('no consume cuentas no seleccionadas ni admite duplicados', () => {
  assert.match(build(initial(), ['propia', 'otra'], 9000).error, /insuficientes/);
  assert.match(build(initial(), ['propia', 'propia'], 100).error, /repetir/);
  assert.ok(build(initial(), []).error);
});
test('bloquea saldo insuficiente, falta de inicio y tipo de cambio', () => {
  const data = initial(); assert.match(build(data, undefined, 20001).error, /insuficientes/);
  data.tiposCambioFinancieros = []; assert.match(build(data).error, /cambio/);
  delete data.cuentasBancos[0].fondosCuenta; assert.match(build(data).error, /saldo propio inicial/);
});
test('no usa entradas posteriores a la fecha ni operaciones anteriores al corte', () => {
  const data = initial(); data.cuentasBancos[0].fondosCuenta.saldoPropioInicial = 0;
  data.cobros.push({ id: 'c1', fechaCobro: '2026-12-10', cuentaBancoId: 'propia', montoRecibidoReal: 1000 });
  assert.match(build(data, ['propia'], 500).error, /insuficientes/);
  assert.match(build(data, ['propia'], 500, '2026-12-01').error, /posterior al corte/);
});
test('reservas financieras de operaciones no descargadas no quedan disponibles', () => {
  const data = initial(); data.prestamosFinancieros[0].fondosAplicaciones = [{ pagoId: 'pendiente-de-descarga', monto: 100 }];
  const plan = build(data, undefined, 16000);
  assert.equal(plan.montoFinanciero, 8000); assert.equal(plan.montoPropio, 8000);
});
test('guardar descuenta cada fondo y anular devuelve ambos sin duplicar el pago', () => {
  const data = initial(), plan = build(data); data.pagosProveedores.push(operation(plan));
  let control = context.getControlFondosCuentas(data, '2026-12-09');
  assert.equal(control.cuentas.find(row => row.cuentaBancoId === 'propia').disponiblePropio, 0);
  assert.equal(control.cuentas.find(row => row.cuentaBancoId === 'otra').disponiblePropio, 0);
  assert.equal(context.getFuenteFinancieraFondos('prestamo', 'l1', data).disponibles, 0);
  data.pagosProveedores[0].activo = false;
  control = context.getControlFondosCuentas(data, '2026-12-09');
  assert.equal(control.cuentas.find(row => row.cuentaBancoId === 'propia').disponiblePropio, 5000);
  assert.equal(context.getFuenteFinancieraFondos('prestamo', 'l1', data).disponibles, 300);
  assert.equal(context.validateFondosMulticuenta(data.pagosProveedores[0], 'pagosProveedores', data), '');
});
test('editar excluye el consumo anterior, conserva el cambio y cambia solo el reparto', () => {
  const data = initial(), plan = build(data); data.pagosProveedores.push(operation(plan));
  data.tiposCambioFinancieros[0].compra = 30;
  const edited = build(data, undefined, 18000, '2026-12-09', 'pagosProveedores:p1', plan);
  assert.equal(edited.error, undefined); assert.equal(edited.aportes[0].conversion.tasa, 40); assert.equal(edited.montoPropio, 6000);
  assert.equal(valid(data, edited), '');
});
test('fondos propios en USD guardan y descuentan el importe nativo', () => {
  const data = initial(); data.prestamosFinancieros = []; data.cuentasBancos[1].fondosCuenta.saldoPropioInicial = 10;
  const plan = build(data, ['usd', 'otra'], 500); assert.equal(plan.error, undefined);
  assert.equal(plan.aportes[0].monto, 10); assert.equal(plan.aportes[1].monto, 100);
  data.pagosProveedores.push(operation(plan));
  assert.equal(context.getControlFondosCuentas(data, '2026-12-09').cuentas[1].disponiblePropio, 0);
});
test('redondeo en USD conserva el total C$ y no excede centavos disponibles', () => {
  const data = initial(); data.tiposCambioFinancieros[0].compra = 36.6;
  const plan = build(data, ['usd', 'propia'], 12000);
  assert.equal(plan.error, undefined); assert.equal(plan.aportes[0].monto, 300);
  assert.equal(plan.montoFinanciero + plan.montoPropio, 12000); assert.equal(valid(data, plan), '');
  const tiny = build(data, ['usd', 'propia'], 0.01);
  assert.equal(tiny.error, undefined); assert.equal(tiny.montoPropio, 0.01);
});
test('validador rechaza importes, monedas, fuentes y cambio alterados', () => {
  const data = initial(), base = build(data);
  for (const mutate of [plan => { plan.aportes[0].monto += 1; }, plan => { plan.montoPropio += 1; }, plan => { plan.fuentes = []; }, plan => { plan.aportes[0].conversion.bancoId = 'otra'; }, plan => { plan.aportes[0].conversion.fechaOperacion = '2026-12-08'; }, plan => { plan.aportes[0].moneda = 'EUR'; }]) {
    const plan = JSON.parse(JSON.stringify(base)); mutate(plan); assert.notEqual(valid(data, plan), '');
  }
});
test('Casa pagado comparte reservas; pendiente no admite un reparto consumido', () => {
  const data = initial(), plan = build(data), record = { ...operation(plan), monto: 20000, fecha: '2026-12-02', estadoCreditoCasa: 'Pagado' };
  delete record.montoPagado;
  assert.equal(context.validateFondosMulticuenta(record, 'casaGastos', data), '');
  data.casaGastos.push(record); assert.equal(context.getFuenteFinancieraFondos('prestamo', 'l1', data).disponibles, 0);
  record.estadoCreditoCasa = 'Pendiente'; assert.match(context.validateFondosMulticuenta(record, 'casaGastos', data), /pendiente/);
});
test('bloquea gasto retroactivo que dejaría negativo un día posterior', () => {
  const data = initial(); data.cuentasBancos[0].fondosCuenta.saldoPropioInicial = 1000;
  data.gastos.push({ id: 'g1', fecha: '2026-12-05', monto: 900, cuentaBancoId: 'propia', financiamiento: { origen: 'propios' } });
  data.cobros.push({ id: 'c1', fechaCobro: '2026-12-06', montoRecibidoReal: 900, cuentaBancoId: 'propia' });
  assert.ok(build(data, ['propia'], 400, '2026-12-04').error);
});
test('no permite anular un cobro cuyos fondos ya fueron consumidos', () => {
  const data = initial(); data.cuentasBancos[0].fondosCuenta.saldoPropioInicial = 0;
  data.cobros.push({ id: 'c1', fechaCobro: '2026-12-02', montoRecibidoReal: 1000, cuentaBancoId: 'propia' });
  const plan = build(data, ['propia'], 800); data.pagosProveedores.push(operation(plan));
  const next = { ...data, cobros: [{ ...data.cobros[0], activo: false }] };
  assert.match(context.validatePropiosMulticuentaConsumidos(next, data), /sin respaldo/);
});
test('normalizar y JSON conservan aportes, conversiones y orden sin compartir referencias', () => {
  const plan = build(initial()), normalized = context.normalizeFinanciamientoPago(plan);
  assert.equal(JSON.stringify(normalized), JSON.stringify(plan)); normalized.aportes[0].conversion.tasa = 1;
  assert.equal(plan.aportes[0].conversion.tasa, 40);
  assert.equal(context.fondosMulticuentaCuentaFields(plan).cuentaBancoId, '');
  assert.match(context.fondosMulticuentaCuentaFields(plan).cuentaBancoNombre, /usd.*propia.*otra/);
});
test('vista previa informa cuenta, moneda, tipo, cambio y total, escapando HTML', () => {
  const plan = build(initial()); plan.aportes[0].cuentaBancoNombre = '<script>x</script>';
  const html = context.renderFondosMulticuentaPreview(plan);
  assert.match(html, /Saldrá/); assert.match(html, /20000/); assert.match(html, /USD 300/); assert.match(html, /Compra 40/);
  assert.ok(html.includes('&lt;script&gt;')); assert.ok(!html.includes('<script>'));
});
test('los tres módulos conservan el reparto y la cuenta descriptiva al normalizar', () => {
  Object.assign(context, {
    parseMoney: value => Number(value ?? 0), toDateInputValue: value => value || '', nowIso: () => '2026-12-09T12:00:00Z', generateId: () => 'id',
    normalizeBankType: value => value || '', isCasaCreditPaymentMethod: value => value === 'credito', normalizeCasaCreditStatus: value => value
  });
  for (const name of ['fondosControlFields', 'normalizePagoProveedorRecord', 'normalizeGastoRecord', 'normalizeCasaGastoRecord']) vm.runInContext(fn(name), context);
  const plan = build(initial());
  for (const name of ['normalizePagoProveedorRecord', 'normalizeGastoRecord', 'normalizeCasaGastoRecord']) {
    const result = context[name]({ id: 'x', monto: 20000, montoPagado: 20000, fecha: '2026-12-09', cuentaBancoId: 'incorrecta', financiamiento: plan });
    assert.equal(result.cuentaBancoId, ''); assert.match(result.cuentaBancoNombre, /usd.*propia.*otra/);
    assert.equal(result.financiamiento.aportes.length, 3); assert.equal(result.fondosControlado, true);
  }
  const casa = context.normalizeCasaGastoRecord({ id: 'casa', metodoPagoId: 'credito', estadoCreditoCasa: 'Pagado', fechaPago: '2026-12-09', metodoPagoSalidaId: 'debito', financiamiento: plan });
  assert.equal(casa.fechaPago, '2026-12-09'); assert.equal(casa.metodoPagoSalidaId, 'debito');
});
test('formulario conserva el modo anterior y selecciona las cuentas del nuevo reparto', () => {
  context.appData = initial();
  Object.assign(context, { buildFinancieroDisponibleCuentaGroups: () => [], buildFinancieroCuentaGroups: () => [], getPrestamoFondos: () => ({ disponibles: 300 }), getBankAccountDisplayName: (_id, name) => name });
  for (const name of ['parseFondosSeleccion', 'fondosSeleccion', 'renderFondosMulticuentaSelector', 'renderOrigenFondos']) vm.runInContext(fn(name), context);
  const html = context.renderOrigenFondos(build(context.appData));
  assert.match(html, /value="multicuenta" selected/);
  assert.equal((html.match(/name="fondosCuentas"/g) || []).length, 3);
  assert.match(html, /data-funding-move="up"/);
  const old = context.renderOrigenFondos({ version: 4, origen: 'financiero_mixto', montoFinanciero: 100, bancoId: 'propia', fuentes: [] });
  assert.match(old, /value="financiero_mixto" selected/);
  assert.ok(!old.includes('value="multicuenta" selected'));
  assert.ok(!context.renderOrigenFondos(null, '', false, 'pagosProveedores', false).includes('name="fondosCuentas"'));
});
test('guardado usa la misma vista previa y exige revisar si cambió el disponible', () => {
  context.appData = initial();
  context.FormData = class { constructor(form) { this.fields = form.fields; } get(key) { return this.fields[key] ?? ''; } has(key) { return key in this.fields; } getAll(key) { return this.fields[key] || []; } };
  context.Event = class { constructor(type) { this.type = type; } };
  vm.runInContext(fn('readFinanciamientoForm'), context);
  const block = { dataset: { fundingMultiEnabled: 'true', fundingOperationKey: 'pagosProveedores:', fundingOriginal: 'null' } };
  const form = { fields: { fondosOrigen: 'multicuenta', fondosCuentas: ['propia', 'usd', 'otra'], fechaPago: '2026-12-09' }, querySelector: () => block,
    dispatchEvent() { block.dataset.fundingPlan = JSON.stringify(build(context.appData, this.fields.fondosCuentas)); } };
  form.dispatchEvent();
  assert.equal(context.readFinanciamientoForm(form, 20000).error, undefined);
  context.appData.cuentasBancos[0].fondosCuenta.saldoPropioInicial = 4500;
  context.appData.cuentasBancos[2].fondosCuenta.saldoPropioInicial = 3500;
  assert.match(context.readFinanciamientoForm(form, 20000).error, /reparto cambió/);
  assert.equal(context.readFinanciamientoForm(form, 20000).error, undefined);
});
test('persistencia mantiene el pendiente de nube y revierte si falla el almacenamiento', () => {
  for (const name of ['fondosOperationSignature', 'markFondosPending', 'persistFundingOperation']) vm.runInContext(fn(name), context);
  let cloud = true, writes = 0, quota = false, message = '';
  Object.assign(context, { isCloudDataSourceActive: () => cloud, renderRoute() {}, notifyAction: (_state, value) => { message = value; }, STORAGE_KEY: 'test-only',
    localStorage: { setItem() { if (quota) throw Error('quota'); writes++; } } });
  const before = initial(), after = { ...before, pagosProveedores: [operation(build(before))] };
  context.appData = after; assert.equal(context.persistFundingOperation(before, {}), true);
  assert.equal(writes, 1); assert.equal(context.appData.pagosProveedores[0]._fondosPending, true);
  cloud = false; quota = true; context.appData = after;
  assert.equal(context.persistFundingOperation(before, {}), false); assert.equal(context.appData, before);
  quota = false; context.appData = after; assert.equal(context.persistFundingOperation(before, {}), true); assert.equal(writes, 2);
});
test('auditoría y Excel no suman consumos de monedas distintas como un solo importe', () => {
  for (const name of ['getConversionesFondos', 'getConversionesProveedores', 'fondosExcelCells', 'remapFinanciamientoConversion']) vm.runInContext(fn(name), context);
  Object.assign(context, { xlsxText: value => ({ value, type: 'text' }), xlsxMoney: value => ({ value, type: 'money' }) });
  const data = initial(), plan = build(data); data.pagosProveedores.push(operation(plan));
  const cells = context.fondosExcelCells(data.pagosProveedores[0], {});
  assert.equal(cells.length, 11); assert.equal(cells[2].value, 12000); assert.equal(cells[3].value, 8000);
  assert.match(cells[4].value, /USD.*NIO/); assert.equal(cells[5].type, 'text');
  assert.equal(context.getConversionesFondos(data)[0].montoNio, 12000);
  assert.equal(context.getConversionesProveedores(data.pagosProveedores)[0].montoUsd, 300);
  const mapped = context.remapFinanciamientoConversion(plan, new Map([['usd', 'usd-nuevo']]));
  assert.equal(mapped.aportes[0].cuentaBancoId, 'usd-nuevo'); assert.equal(mapped.fuentes[0].conversion.bancoId, 'usd-nuevo');
  assert.equal(plan.aportes[0].cuentaBancoId, 'usd');
});
const cloudStart = source.indexOf('    async function processSessionChangeGroup(');
const cloudEnd = source.indexOf('\n    async function ', cloudStart + 1);
Object.assign(context, { uniqueSessionChangesById: changes => changes, buildSessionCloudDiagnostic: (_label, error) => ({ message: error.message }) });
vm.runInContext(source.slice(cloudStart, cloudEnd), context);
context.appData = initial(); context.appData.pagosProveedores.push(operation(build(context.appData)));
Promise.all([context.processSessionChangeGroup([], {})]).then(([empty]) => {
  test('un grupo vacío no contacta servicios aunque existan repartos multicuenta', () => {
    assert.equal(empty.ok, true); assert.equal(empty.count, 0);
  });
  process.stdout.write(`${count} comprobaciones multicuenta aprobadas.\n`);
}).catch(error => { console.error(error); process.exitCode = 1; });
