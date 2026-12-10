// Ejecutar con node tests/fondos-cuentas.test.cjs. Sin aplicación, navegador, persistencia ni red.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8');
const code = source.slice(source.indexOf('  function fondosCuentaMoneyValido('), source.indexOf('  function renderFondosCuentas('));
function functionSource(name) {
  const from = source.indexOf(`  function ${name}(`);
  assert.ok(from >= 0, `existe ${name}`);
  const next = source.indexOf('\n  function ', from + 1);
  return source.slice(from, next);
}
const context = vm.createContext({
  isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
  bancoFechaValida: value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value,
  cleanText: value => String(value ?? '').trim(),
  roundMoney: value => Math.round((value + Number.EPSILON) * 100) / 100,
  getCanonicalBankId: (id, banks) => banks.find(bank => bank.id === id)?.consolidadoEnId || id,
  isCloudDeletedRecord: value => value._deleted === true,
  isFondosCompartidos: value => [4, 5].includes(value?.version),
  isFondosMulticuenta: value => value?.version === 5,
  paymentMethodRequiresBank: value => value === 'Transferencia',
  financieroMoney: (value, moneda) => `${moneda} ${value}`,
  getFuenteFinancieraFondos: (tipo, id, data) => {
    const record = data[tipo === 'prestamo' ? 'prestamosFinancieros' : 'ingresosFinancieros'].find(item => item.id === id);
    return record.balance || { disponibles: record.netoRecibido ?? record.ventaBruta - record.costo };
  }
});
for (const name of ['fondosOperacionKey', 'getFondosOperaciones']) vm.runInContext(functionSource(name), context);
vm.runInContext(code, context);
const start = { version: 1, moneda: 'NIO', fechaCorte: '2026-12-01', saldoPropioInicial: 1000, createdAt: '2026-12-02T00:00:00Z' };
const initial = () => ({ cuentasBancos: [{ id: 'bac', nombre: 'BAC C$', activo: true, fondosCuenta: { ...start } }], cobros: [], pagosProveedores: [], gastos: [], casaGastos: [], prestamosFinancieros: [], ingresosFinancieros: [] });
const calculate = data => context.getControlFondosCuentas(data, '2026-12-09');
const row = data => calculate(data).cuentas[0];
const cobro = (overrides = {}) => ({ id: 'c1', cuentaBancoId: 'bac', fechaCobro: '2026-12-02', montoRecibidoReal: 980, montoAplicadoOC: 1000, retencionMonto: 20, activo: true, ...overrides });
const gasto = (overrides = {}) => ({ id: 'g1', cuentaBancoId: 'bac', fecha: '2026-12-03', monto: 300, financiamiento: { origen: 'propios' }, activo: true, ...overrides });
let passed = 0;
function test(name, fn) { fn(); passed++; process.stdout.write(`OK ${name}\n`); }
test('inicio, cobro neto y salida propia; no cuenta retención', () => {
  const data = initial(); data.cobros.push(cobro()); data.gastos.push(gasto());
  const before = JSON.stringify(data);
  assert.equal(row(data).disponiblePropio, 1680);
  assert.equal(JSON.stringify(data), before, 'el cálculo no modifica datos');
});
test('corte al cierre: excluye día de corte y movimientos futuros', () => {
  const data = initial(); data.cobros.push(cobro({ fechaCobro: '2026-12-01' }), cobro({ id: 'c2', fechaCobro: '2026-12-10' }));
  assert.equal(row(data).disponiblePropio, 1000);
});
test('editar reemplaza el movimiento; anular libera su efecto', () => {
  const data = initial(); data.cobros.push(cobro()); data.gastos.push(gasto());
  data.gastos[0].monto = 200; assert.equal(row(data).disponiblePropio, 1780);
  data.gastos[0].activo = false; assert.equal(row(data).disponiblePropio, 1980);
  data.cobros[0].activo = false; assert.equal(row(data).disponiblePropio, 1000);
});
test('mixto descuenta únicamente propios; compra automática una sola vez', () => {
  const data = initial(); data.comprasProveedores = [{ id: 'compra', totalCompra: 700 }];
  data.pagosProveedores.push({ ...gasto(), id: 'p1', fechaPago: '2026-12-03', montoPagado: 700, autoGenerado: true, compraProveedorId: 'compra', financiamiento: { version: 4, origen: 'financiero_mixto', montoFinanciero: 500 } });
  assert.equal(row(data).salidas, 200); assert.equal(row(data).disponiblePropio, 800);
});
test('Casa pendiente no consume; Casa pagado directo comparte la cuenta', () => {
  const data = initial(); data.casaGastos.push(gasto({ estadoCreditoCasa: 'Pendiente' }));
  assert.equal(row(data).disponiblePropio, 1000);
  delete data.casaGastos[0].estadoCreditoCasa; assert.equal(row(data).disponiblePropio, 700);
});
test('crédito Casa pagado sin fecha real no inventa disponibilidad', () => {
  const data = initial(); data.casaGastos.push(gasto({ estadoCreditoCasa: 'Pagado' }));
  assert.equal(row(data).disponiblePropio, null);
  assert.match(row(data).incidencias.join(' '), /fecha real/);
});
test('abono bancario queda pendiente de clasificar, sin atribuirlo a propios', () => {
  const data = initial(); data.prestamosFinancieros.push({ id: 'l1', cuentaBancoId: 'bac', moneda: 'NIO', fechaDesembolso: '2026-12-01', netoRecibido: 500, abonos: [{ id: 'a1', cuentaBancoId: 'bac', fechaPago: '2026-12-04', moneda: 'NIO', montoPagado: 100 }] });
  assert.equal(row(data).disponiblePropio, null); assert.equal(row(data).salidas, 0);
  assert.match(row(data).incidencias.join(' '), /Abono a1/);
});
test('saldo negativo histórico permanece visible aunque un cobro posterior lo cubra', () => {
  const data = initial(); data.gastos.push(gasto({ monto: 1200 })); data.cobros.push(cobro({ fechaCobro: '2026-12-04' }));
  assert.equal(row(data).saldoCalculado, 780); assert.equal(row(data).disponiblePropio, null);
});
test('origen desconocido, ID duplicado e importe inválido bloquean cifra utilizable', () => {
  for (const records of [[gasto({ financiamiento: null })], [gasto(), gasto()], [gasto({ monto: 0.001 })]]) {
    const data = initial(); data.gastos = records; assert.equal(row(data).disponiblePropio, null);
  }
});
test('monedas separadas: no suma C$ a US$ ni deduce moneda del nombre', () => {
  const data = initial(); data.cuentasBancos[0].fondosCuenta.moneda = 'USD'; data.cobros.push(cobro());
  assert.equal(row(data).disponiblePropio, null); assert.match(row(data).incidencias.join(' '), /conversión/);
  const noStart = initial(); delete noStart.cuentasBancos[0].fondosCuenta;
  assert.equal(row(noStart).moneda, ''); assert.equal(row(noStart).disponiblePropio, null);
});
test('operación totalmente financiera en USD no consume propios', () => {
  const data = initial(); data.cuentasBancos[0].fondosCuenta.moneda = 'USD';
  data.gastos.push(gasto({ financiamiento: { version: 4, origen: 'financiero', montoFinanciero: 300 } }));
  assert.equal(row(data).disponiblePropio, 1000);
});
test('financiero separado de propios; fuentes anuladas no suman', () => {
  const data = initial(); data.prestamosFinancieros.push({ id: 'l1', cuentaBancoId: 'bac', moneda: 'NIO', fechaDesembolso: '2026-12-02', netoRecibido: 12000 }, { id: 'l2', cuentaBancoId: 'bac', moneda: 'NIO', netoRecibido: 8000, activo: false });
  assert.equal(row(data).financieros[0].disponible, 12000); assert.equal(row(data).disponiblePropio, 1000);
});
test('alias bancarios y múltiples cuentas no mezclan saldos', () => {
  const data = initial(); data.cuentasBancos.push({ id: 'old', consolidadoEnId: 'bac' }, { id: 'otra', nombre: 'Otra', fondosCuenta: { ...start, saldoPropioInicial: 50 } });
  data.cobros.push(cobro({ cuentaBancoId: 'old' }));
  const result = calculate(data); assert.equal(result.cuentas.length, 2);
  assert.equal(result.cuentas[0].disponiblePropio, 1980); assert.equal(result.cuentas[1].disponiblePropio, 50);
});
test('configuración inválida o de versión desconocida no habilita saldo', () => {
  for (const invalid of [{ ...start, version: 2 }, { ...start, saldoPropioInicial: -1 }, { ...start, saldoPropioInicial: 0.001 }, { ...start, moneda: 'EUR' }]) {
    const data = initial(); data.cuentasBancos[0].fondosCuenta = invalid; assert.equal(row(data).disponiblePropio, null);
  }
});
test('cuenta ausente impide mostrar cálculo parcial como utilizable', () => {
  const data = initial(); data.cobros.push(cobro({ cuentaBancoId: 'missing' }));
  assert.equal(row(data).disponiblePropio, null); assert.equal(calculate(data).incidencias.length, 1);
});
test('saldo financiero usa las aplicaciones reales, incluidas reservas no descargadas', () => {
  const real = vm.createContext({ ...context,
    sumMoney: (list, get) => list.reduce((sum, item) => Math.round((sum + get(item)) * 100) / 100, 0),
    ingresoFinancieroNeto: record => record.ventaBruta - record.costo
  });
  for (const name of ['fondosOperacionKey', 'getFondosOperaciones', 'getFondosPartes', 'getFuenteFinanciera', 'fondosReservaKey', 'getFuenteFinancieraFondos']) vm.runInContext(functionSource(name), real);
  vm.runInContext(code, real);
  const data = initial();
  data.prestamosFinancieros.push({ id: 'l1', activo: true, cuentaBancoId: 'bac', moneda: 'NIO', fechaDesembolso: '2026-12-02', netoRecibido: 12000, fondosAplicaciones: [{ pagoId: 'aun-no-descargado', monto: 1000 }] });
  data.pagosProveedores.push({ id: 'p1', activo: true, cuentaBancoId: 'bac', fechaPago: '2026-12-03', montoPagado: 2200, financiamiento: { version: 4, origen: 'financiero_mixto', montoFinanciero: 2000, fuentes: [{ tipo: 'prestamo', id: 'l1', monto: 2000 }] } });
  assert.equal(real.getControlFondosCuentas(data, '2026-12-09').cuentas[0].financieros[0].disponible, 9000);
  assert.equal(real.getControlFondosCuentas(data, '2026-12-09').cuentas[0].disponiblePropio, 800);
  data.pagosProveedores[0].activo = false;
  assert.equal(real.getControlFondosCuentas(data, '2026-12-09').cuentas[0].financieros[0].disponible, 11000);
});
test('guardar inicio exige permiso y confirmación; no sobrescribe y revierte ante fallo local', () => {
  const data = initial(); delete data.cuentasBancos[0].fondosCuenta;
  let writes = 0, changes = 0, error = '', fail = false, permitted = true;
  const save = vm.createContext({ ...context, appData: data, financieroState: {}, STORAGE_KEY: 'test-only',
    nowIso: () => '2026-12-09T12:00:00Z', todayInputValue: () => '2026-12-09',
    requireRolePermission: () => permitted,
    financieroError: message => { error = message; }, renderRoute() {},
    registerSessionChange: () => { changes++; },
    localStorage: { setItem: () => { if (fail) throw Error('quota'); writes++; } },
    FormData: class { constructor(fields) { this.fields = fields; } get(key) { return this.fields[key] ?? ''; } has(key) { return Boolean(this.fields[key]); } }
  });
  vm.runInContext(code + functionSource('saveFondosCuentaInicio'), save);
  const fields = { cuentaBancoId: 'bac', moneda: 'NIO', fechaCorte: '2026-12-01', saldoPropioInicial: '500.00', confirmado: 'on' };
  save.saveFondosCuentaInicio({ ...fields, confirmado: '' }); assert.equal(writes, 0);
  permitted = false; save.saveFondosCuentaInicio(fields); assert.equal(writes, 0); permitted = true;
  fail = true; save.saveFondosCuentaInicio(fields); assert.equal(save.appData.cuentasBancos[0].fondosCuenta, undefined); assert.equal(changes, 0);
  fail = false; save.saveFondosCuentaInicio(fields); assert.equal(writes, 1); assert.equal(changes, 1);
  assert.equal(save.appData.cuentasBancos[0].fondosCuenta.saldoPropioInicial, 500);
  save.saveFondosCuentaInicio({ ...fields, saldoPropioInicial: '900' }); assert.equal(writes, 1); assert.match(error, /todavía no tenga/);
});
test('catálogo conserva el inicio al normalizar y al serializar JSON', () => {
  const normalize = vm.createContext({ ...context,
    nowIso: () => '2026-12-09T12:00:00Z',
    generateId: () => 'unused', clonePlainObject: value => JSON.parse(JSON.stringify(value)),
    getBankEnabledMethods: () => ['Débito'], normalizeBankType: () => 'Débito',
    isPaymentTermsCatalog: () => false
  });
  vm.runInContext(functionSource('normalizeCatalogRecord'), normalize);
  const bank = initial().cuentasBancos[0];
  const normalized = normalize.normalizeCatalogRecord(bank, { id: 'cuentasBancos', fields: [] });
  assert.deepEqual(JSON.parse(JSON.stringify(normalized.fondosCuenta)), start);
  assert.notEqual(normalized.fondosCuenta, bank.fondosCuenta);
});
test('vista muestra incidencias y escapa nombres sin ejecutar la aplicación', () => {
  const render = vm.createContext({ ...context, appData: initial(), financieroState: { message: '', messageType: 'success' },
    todayInputValue: () => '2026-12-09', canCurrentRole: () => false,
    getCatalogRecords: () => [], renderFinancieroTabs: () => '<nav></nav>', formatDate: value => value,
    escapeHtml: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  });
  render.appData.cuentasBancos[0].nombre = '<script>no</script>';
  render.appData.gastos.push(gasto({ financiamiento: null }));
  vm.runInContext(code + functionSource('renderFondosCuentas'), render);
  const html = render.renderFondosCuentas();
  assert.match(html, /Pendiente de revisión/); assert.match(html, /&lt;script&gt;/); assert.ok(!html.includes('<script>'));
});
process.stdout.write(`${passed} comprobaciones aprobadas.\n`);
