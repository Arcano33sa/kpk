// Simulación local de transacciones con reintentos y conflictos. No usa Firebase ni red.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../app.js'), 'utf8');
function fn(name) {
  const match = new RegExp(`^([ ]*)(?:async )?function ${name}\\(`, 'm').exec(source);
  assert.ok(match, name);
  const from = match.index;
  for (let end = source.indexOf('\n', from); end >= 0; end = source.indexOf('\n', end + 1)) {
    const candidate = source.slice(from, end);
    try { new vm.Script(candidate); return candidate; } catch (_) { /* Aún no termina la declaración. */ }
  }
  throw Error(`No se pudo extraer ${name}`);
}
const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
const root = 'workspaces/test';
const bankPath = id => `${root}/catalogos/cuentasBancos/items/${id}`;
function memoryFirestore(initial) {
  const records = new Map(Object.entries(copy(initial))), versions = new Map();
  const protocolPath = `${root}/metadata/fondosCuentasControl`;
  records.set(protocolPath, { version: 1, revision: 1 });
  let retries = 0, commits = 0;
  const ref = path => ({ path, id: path.split('/').at(-1), parent: { id: path.split('/').at(-2) } });
  const snapshot = path => ({ id: ref(path).id, ref: ref(path), exists: () => records.has(path), data: () => copy(records.get(path)) });
  const api = {
    doc: (_db, ...segments) => ref(segments.join('/')),
    collection: (_db, ...segments) => ref(segments.join('/')),
    getDocsFromServer: async collection => ({ forEach(callback) { for (const path of records.keys()) if (path.startsWith(`${collection.path}/`) && !path.slice(collection.path.length + 1).includes('/')) callback(snapshot(path)); } }),
    async runTransaction(_db, callback) {
      for (let attempt = 0; attempt < 8; attempt++) {
        const reads = new Map(), writes = [];
        const transaction = {
          async get(reference) { assert.equal(writes.length, 0, 'todas las lecturas preceden a las escrituras'); reads.set(reference.path, versions.get(reference.path) || 0); return snapshot(reference.path); },
          set(reference, value, options) { writes.push({ path: reference.path, value: copy(value), merge: options?.merge }); }
        };
        const result = await callback(transaction);
        if ([...reads].some(([path, version]) => (versions.get(path) || 0) !== version)) { retries++; continue; }
        const priorProtocol = records.get(protocolPath), nextProtocol = writes.find(write => write.path === protocolPath)?.value;
        const protectedWrite = writes.some(write => /\/(catalogos|cobros|pagosProveedores|gastos|casaGastos|prestamosFinancieros)\//.test(write.path));
        if (priorProtocol && protectedWrite && nextProtocol?.revision !== priorProtocol.revision + 1) throw Error('Versión anterior sin revisión compartida: escritura rechazada.');
        if (nextProtocol && (nextProtocol.version !== 1 || nextProtocol.revision !== (priorProtocol?.revision || 0) + 1)) throw Error('Revisión de protocolo inválida.');
        for (const write of writes) { records.set(write.path, write.merge ? { ...(records.get(write.path) || {}), ...write.value } : write.value); versions.set(write.path, (versions.get(write.path) || 0) + 1); }
        if (writes.length) commits++;
        return result;
      }
      throw Error('Demasiados conflictos simulados.');
    }
  };
  return { api, records, ref, get retries() { return retries; }, get commits() { return commits; } };
}
function bank(id = 'bac', own = 1000, currency = 'NIO') {
  return { id, nombre: id, activo: true, fondosCuenta: { version: 1, moneda: currency, saldoPropioInicial: own, fechaCorte: '2026-12-01', createdAt: '2026-12-02T00:00:00Z' } };
}
function data(banks = [bank()]) { return { cuentasBancos: banks, cobros: [], pagosProveedores: [], gastos: [], casaGastos: [], prestamosFinancieros: [], ingresosFinancieros: [], tiposCambioFinancieros: [] }; }
function device(database, input) {
  const context = vm.createContext({ appData: copy(input), db: {}, fs: database.api, context: { db: {}, fs: database.api }, stamp: 'stamp', state: {}, metadataRef: database.ref(`${root}/metadata/system`),
    FIRESTORE_WORKSPACE_ID_PLACEHOLDER: 'test', FIRESTORE_METADATA_SYSTEM_ID: 'system', FIRESTORE_IMPORT_BATCH_LIMIT: 450, STORAGE_KEY: 'test-only',
    isPlainObject: value => value !== null && typeof value === 'object' && !Array.isArray(value),
    cleanText: value => String(value ?? '').trim(), roundMoney: value => Math.round((value + Number.EPSILON) * 100) / 100,
    sumMoney: (items, get) => Math.round(items.reduce((sum, item) => sum + get(item), 0) * 100) / 100,
    isCloudDeletedRecord: value => value._deleted === true,
    bancoFechaValida: value => /^\d{4}-\d{2}-\d{2}$/.test(value || ''), todayInputValue: () => '2026-12-09', nowIso: () => '2026-12-09T12:00:00Z',
    paymentMethodRequiresBank: () => true, isWorkPeriodClosed: () => false, canCurrentRole: () => true,
    sanitario: null, sanitizeFirestoreDocId: value => value, stripUndefinedForFirestore: value => copy(value),
    getFirestoreTimestampValue: () => 'server-time', ingresoFinancieroNeto: value => value.ventaBruta - value.costo,
    financieroMoney: (value, currency) => `${currency} ${value}`, simpleHashText: value => require('node:crypto').createHash('sha256').update(value).digest('hex'),
    localStorage: { setItem() {} }, saveData() {}, validateBancoTransition: () => '', validatePrestamosFinancieros: () => [], findAutoPagoCompraContado: () => null
  });
  for (const name of ['getCanonicalBankId', 'mapBankReferences', 'bankConsolidationSignature', 'clonePlainObject', 'isFondosCompartidos', 'isFondosMulticuenta', 'fondosMulticuentaCuentaFields', 'fondosSinOperacion', 'fondosCuentaMoneyValido', 'validateFondosCuentaInicio', 'getFondosPropiosAccountIds', 'getFondosPropiosMovimientos', 'buildFondosPropiosControl', 'prepareFondosPropiosSnapshot', 'fondosOperacionKey', 'getFondosOperaciones', 'getFondosPartes', 'getFuenteFinanciera', 'fondosReservaKey', 'getFuenteFinancieraFondos', 'getControlFondosCuentas', 'validatePropiosMulticuentaConsumidos', 'buildFondosMulticuenta', 'validateFondosMulticuenta', 'validateFondosCompartidos', 'fondosOperationSignature', 'normalizeFinanciamientoPago', 'validateFuenteFinancieraTransition', 'buildFondosAbono', 'validateFondosAbono', 'ensureFondosPropiosProtocol', 'prepareFondosPropiosCloud', 'writeFondosPropiosCloud', 'mirrorFondosPropiosCloud', 'commitFondosCompartidosEntries', 'commitFinanciamientoEntries', 'commitEntries']) vm.runInContext(fn(name), context);
  return context;
}
function payment(ctx, id, amount, ids = ['bac']) {
  const plan = ctx.buildFondosMulticuenta(ids, amount, '2026-12-09', '', null, ctx.appData);
  assert.equal(plan.error, undefined);
  return { id, fechaPago: '2026-12-09', montoPagado: amount, financiamiento: plan, fondosControlado: true, activo: true, revisionFinanciamiento: 0 };
}
function entry(database, collection, payload, operation = 'crear') {
  return { write: { ref: database.ref(`${root}/${collection}/${payload.id}`), payload, change: { operation } }, changes: [{ id: payload.id }] };
}
let passed = 0;
async function test(name, run) { await run(); passed++; process.stdout.write(`OK ${name}\n`); }
(async () => {
  await test('dos equipos no pueden consumir el mismo saldo propio', async () => {
    const b = bank(), db = memoryFirestore({ [bankPath('bac')]: b }), a = device(db, data([b])), c = device(db, data([b]));
    const p1 = payment(a, 'p1', 800), p2 = payment(c, 'p2', 800);
    a.appData.pagosProveedores.push(p1); c.appData.pagosProveedores.push(p2);
    const results = await Promise.allSettled([a.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', p1)], a.context), c.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', p2)], c.context)]);
    assert.equal(results.filter(item => item.status === 'fulfilled').length, 1);
    assert.equal(db.records.get(bankPath('bac')).fondosPropiosControl.movimientos.length, 1);
    assert.ok(db.retries > 0); assert.equal(c.appData.pagosProveedores.length, 1, 'se conserva el pendiente rechazado');
  });
  await test('el protocolo se activa antes del primer control y rechaza escritores anteriores', async () => {
    const b = bank(), db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, data([b]));
    const path = `${root}/metadata/fondosCuentasControl`; db.records.delete(path);
    await ctx.ensureFondosPropiosProtocol(ctx.context);
    assert.equal(db.records.get(path).revision, 1);
    await assert.rejects(db.api.runTransaction({}, async transaction => transaction.set(db.ref(`${root}/cobros/old`), { id: 'old' })), /Versión anterior/);
    assert.equal(db.records.has(`${root}/cobros/old`), false);
  });
  await test('reintentar una confirmación no duplica el consumo', async () => {
    const b = bank(), db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, data([b])), p = payment(ctx, 'p1', 800);
    ctx.appData.pagosProveedores.push(p); const write = entry(db, 'pagosProveedores', p);
    await ctx.commitFondosCompartidosEntries([write], ctx.context);
    await ctx.commitFondosCompartidosEntries([write], ctx.context);
    assert.equal(db.records.get(bankPath('bac')).fondosPropiosControl.movimientos.length, 1);
    assert.equal(ctx.getControlFondosCuentas(ctx.appData, '2026-12-09').cuentas[0].disponiblePropio, 200);
  });
  await test('editar y anular actualizan operación, cuenta y reservas juntas', async () => {
    const b = bank(), db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, data([b])), p = payment(ctx, 'p1', 800);
    ctx.appData.pagosProveedores.push(p); await ctx.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', p)], ctx.context);
    const saved = ctx.appData.pagosProveedores[0], plan = ctx.buildFondosMulticuenta(['bac'], 600, saved.fechaPago, 'pagosProveedores:p1', saved.financiamiento, ctx.appData);
    const edited = { ...saved, montoPagado: 600, financiamiento: plan };
    ctx.appData.pagosProveedores = [edited]; await ctx.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', edited, 'editar')], ctx.context);
    assert.equal(db.records.get(bankPath('bac')).fondosPropiosControl.movimientos[0].monto, -600);
    const cancelled = { ...ctx.appData.pagosProveedores[0], activo: false, estado: 'Anulado' }; ctx.appData.pagosProveedores = [cancelled];
    await ctx.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', cancelled, 'anular')], ctx.context);
    assert.equal(db.records.get(bankPath('bac')).fondosPropiosControl.movimientos.length, 0);
  });
  await test('cobros netos entran al control; anular uno consumido falla sin escritura parcial', async () => {
    const b = bank('bac', 0), cobro = { id: 'c1', cuentaBancoId: 'bac', fechaCobro: '2026-12-02', montoRecibidoReal: 980, montoAplicadoOC: 1000, activo: true };
    const db = memoryFirestore({ [bankPath('bac')]: b }), input = data([b]); input.cobros = [cobro]; const ctx = device(db, input);
    await ctx.commitEntries([entry(db, 'cobros', cobro)]);
    assert.equal(db.records.get(bankPath('bac')).fondosPropiosControl.movimientos[0].monto, 980);
    const p = payment(ctx, 'p1', 800); ctx.appData.pagosProveedores = [p]; await ctx.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', p)], ctx.context);
    const before = JSON.stringify([...db.records]);
    await assert.rejects(ctx.commitEntries([entry(db, 'cobros', { ...cobro, activo: false }, 'anular')]), /insuficientes/);
    assert.equal(JSON.stringify([...db.records]), before);
  });
  await test('primera inicialización verifica movimientos remotos no descargados', async () => {
    const b = bank(), expense = { id: 'g-remoto', cuentaBancoId: 'bac', fecha: '2026-12-03', monto: 700, financiamiento: { origen: 'propios' }, activo: true };
    const db = memoryFirestore({ [bankPath('bac')]: b, [`${root}/gastos/g-remoto`]: expense }), ctx = device(db, data([b])), p = payment(ctx, 'p1', 800);
    ctx.appData.pagosProveedores = [p];
    await assert.rejects(ctx.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', p)], ctx.context), /insuficientes/);
    assert.equal(db.commits, 0); assert.equal(db.records.has(`${root}/pagosProveedores/p1`), false);
  });
  await test('consulta parcial conserva reservas propias y no inventa créditos aún no descargados', async () => {
    const b = bank(), db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, data([b]));
    b.fondosPropiosControl = ctx.buildFondosPropiosControl(b, [{ key: 'gastos:remoto', fecha: '2026-12-03', monto: -700, moneda: 'NIO' }, { key: 'cobros:no-descargado', fecha: '2026-12-04', monto: 100, moneda: 'NIO' }], 1);
    b.fondosPropiosRevision = 1; ctx.appData.cuentasBancos = [b];
    assert.equal(ctx.getControlFondosCuentas(ctx.appData, '2026-12-09').cuentas[0].disponiblePropio, 300);
  });
  await test('mezcla USD/NIO reserva las fuentes financieras y los propios atómicamente', async () => {
    const usd = bank('usd', 0, 'USD'), nio = bank('bac', 8000), input = data([usd, nio]);
    const loan = { id: 'l1', activo: true, cuentaBancoId: 'usd', moneda: 'USD', fechaDesembolso: '2026-12-02', netoRecibido: 300 };
    input.prestamosFinancieros = [loan]; input.tiposCambioFinancieros = [{ id: 'fx', bancoId: 'usd', bancoNombre: 'usd', fecha: '2026-12-02', compra: 40, version: 1, activo: true }];
    const db = memoryFirestore({ [bankPath('usd')]: usd, [bankPath('bac')]: nio, [`${root}/prestamosFinancieros/l1`]: loan }), ctx = device(db, input), p = payment(ctx, 'p1', 20000, ['usd', 'bac']);
    ctx.appData.pagosProveedores = [p]; await ctx.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', p)], ctx.context);
    assert.equal(db.records.get(`${root}/prestamosFinancieros/l1`).fondosAplicaciones[0].monto, 300);
    assert.equal(db.records.get(bankPath('bac')).fondosPropiosControl.movimientos[0].monto, -8000);
    assert.equal(db.records.get(`${root}/pagosProveedores/p1`).financiamiento.aportes[0].conversion.tasa, 40);
  });
  await test('inicio modificado o control corrupto no se sobrescriben', async () => {
    const b = bank(), input = data([b]), db = memoryFirestore({ [bankPath('bac')]: { ...b, fondosCuenta: { ...b.fondosCuenta, saldoPropioInicial: 900 } } }), ctx = device(db, input), p = payment(ctx, 'p1', 100);
    await assert.rejects(ctx.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', p)], ctx.context), /inicio local/); assert.equal(db.commits, 0);
    db.records.set(bankPath('bac'), { ...b, fondosPropiosRevision: 1, fondosPropiosControl: { version: 99, movimientos: [] } });
    await assert.rejects(ctx.commitFondosCompartidosEntries([entry(db, 'pagosProveedores', p)], ctx.context), /no coincide/); assert.equal(db.commits, 0);
  });
  await test('JSON completo conserva salidas; un respaldo parcial no borra reservas silenciosamente', async () => {
    const b = bank(), input = data([b]), db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, input), p = payment(ctx, 'p1', 800);
    input.pagosProveedores.push(p);
    const prepared = ctx.prepareFondosPropiosSnapshot(input);
    assert.equal(prepared.cuentasBancos[0].fondosPropiosControl.movimientos[0].monto, -800);
    prepared.pagosProveedores = [];
    assert.throws(() => ctx.prepareFondosPropiosSnapshot(prepared), /no contiene todos/);
    assert.equal(input.cuentasBancos[0].fondosPropiosControl, undefined);
  });
  await test('abono de fondos propios descuenta nativo; financiero consume su fuente', async () => {
    const b = bank(), input = data([b]);
    const sourceLoan = { id: 'l1', activo: true, cuentaBancoId: 'bac', moneda: 'NIO', fechaDesembolso: '2026-12-02', netoRecibido: 500, abonos: [] };
    input.prestamosFinancieros = [sourceLoan]; const db = memoryFirestore({ [bankPath('bac')]: b, [`${root}/prestamosFinancieros/l1`]: sourceLoan }), ctx = device(db, input);
    const propios = { id: 'a1', fechaPago: '2026-12-03', cuentaBancoId: 'bac', moneda: 'NIO', montoPagado: 100, activo: true, fondosOrigen: 'propios', fondosFuentes: [] };
    assert.equal(ctx.getFondosPropiosMovimientos('prestamosFinancieros', { ...sourceLoan, abonos: [propios] }, b)[0].monto, -100);
    const funds = ctx.buildFondosAbono('financiero', 'bac', 'NIO', 100, '2026-12-03', input);
    const payment = { ...propios, ...funds }, desired = { ...sourceLoan, abonos: [payment] };
    ctx.appData.prestamosFinancieros = [desired];
    await ctx.commitFinanciamientoEntries([entry(db, 'prestamosFinancieros', desired, 'editar')], ctx.context);
    assert.equal(db.records.get(`${root}/prestamosFinancieros/l1`).fondosAplicaciones[0].monto, 100);
    assert.equal(db.records.get(bankPath('bac')).fondosPropiosControl.movimientos.length, 0);
    assert.equal(ctx.getFuenteFinancieraFondos('prestamo', 'l1', ctx.appData).disponibles, 400);
  });
  await test('un abono puede usar Ingresos; anularlo devuelve esa reserva', async () => {
    const b = bank(), input = data([b]), loan = { id: 'l1', cuentaBancoId: 'bac', moneda: 'NIO', fechaDesembolso: '2026-12-02', netoRecibido: 0, activo: true, abonos: [] };
    const income = { id: 'i1', cuentaBancoId: 'bac', moneda: 'NIO', fecha: '2026-12-02', ventaBruta: 500, costo: 100, activo: true };
    input.prestamosFinancieros = [loan]; input.ingresosFinancieros = [income];
    const db = memoryFirestore({ [bankPath('bac')]: b, [`${root}/prestamosFinancieros/l1`]: loan, [`${root}/ingresosFinancieros/i1`]: income }), ctx = device(db, input);
    const funds = ctx.buildFondosAbono('financiero', 'bac', 'NIO', 100, '2026-12-03', input);
    assert.equal(funds.fondosFuentes[0].tipo, 'ingreso');
    const payment = { id: 'a1', fechaPago: '2026-12-03', cuentaBancoId: 'bac', moneda: 'NIO', montoPagado: 100, activo: true, ...funds }, desired = { ...loan, abonos: [payment] };
    ctx.appData.prestamosFinancieros = [desired]; await ctx.commitFinanciamientoEntries([entry(db, 'prestamosFinancieros', desired)], ctx.context);
    assert.equal(db.records.get(`${root}/ingresosFinancieros/i1`).fondosUtilizados, 100);
    const cancelled = { ...ctx.appData.prestamosFinancieros[0], abonos: [{ ...payment, activo: false, estado: 'Anulado' }] };
    ctx.appData.prestamosFinancieros = [cancelled]; await ctx.commitFinanciamientoEntries([entry(db, 'prestamosFinancieros', cancelled, 'editar')], ctx.context);
    assert.equal(db.records.get(`${root}/ingresosFinancieros/i1`).fondosUtilizados, 0);
    assert.equal(db.records.get(`${root}/ingresosFinancieros/i1`).fondosAplicaciones.length, 0);
  });
  await test('Casa a crédito reserva solo al pagarse y utiliza la fecha real', async () => {
    const b = bank(), db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, data([b]));
    const record = { id: 'casa1', cuentaBancoId: 'bac', fecha: '2026-12-02', fechaPago: '2026-12-05', monto: 100, estadoCreditoCasa: 'Pendiente', financiamiento: { origen: 'propios' } };
    assert.equal(ctx.getFondosPropiosMovimientos('casaGastos', record, b).length, 0);
    const paid = ctx.getFondosPropiosMovimientos('casaGastos', { ...record, estadoCreditoCasa: 'Pagado' }, b);
    assert.equal(paid[0].fecha, '2026-12-05'); assert.equal(paid[0].monto, -100);
    assert.throws(() => ctx.getFondosPropiosMovimientos('casaGastos', { ...record, estadoCreditoCasa: 'Pagado', fechaPago: '' }, b), /fecha real/);
  });
  await test('gasto automático conserva el origen elegido y congela la conversión propia en USD', async () => {
    const b = bank('bac', 10, 'USD'), input = data([b]);
    input.prestamosFinancieros = [{ id: 'l1', activo: true, cuentaBancoId: 'bac', moneda: 'USD', fechaDesembolso: '2026-12-02', netoRecibido: 100 }];
    input.tiposCambioFinancieros = [{ id: 'fx', bancoId: 'bac', bancoNombre: 'bac', fecha: '2026-12-02', compra: 40, version: 1 }];
    const db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, input);
    Object.assign(ctx, { parseMoney: value => Number(value || 0), toDateInputValue: value => value, normalizeBankType: value => value || '', generateId: () => 'auto1',
      normalizeVentaRecord: value => value, normalizeLogisticaVentaRecord: value => value,
      getTransporteGastoTipoActivo: () => ({ id: 'transporte', nombre: 'Transporte' }), findPaymentMethodByValue: () => ({ id: 'debito', nombre: 'Débito' }),
      getBankTypeForPaymentMethod: () => 'Débito', getValidBankForPaymentMethod: () => ctx.appData.cuentasBancos[0] });
    for (const name of ['fondosControlFields', 'normalizeGastoRecord', 'normalizeLogisticaGastoVentaRecord', 'parseFondosSeleccion', 'fondosSeleccion', 'buildFondosCompartidos', 'buildAutoGastoLogisticaVenta']) vm.runInContext(fn(name), ctx);
    assert.equal(ctx.normalizeLogisticaGastoVentaRecord({ monto: 100 }).fondosOrigen, undefined, 'no clasifica históricos por supuesto');
    const venta = { id: 'v1', logistica: { fechaEmbarque: '2026-12-09', gasto: { monto: 100, cuentaBancoId: 'bac', metodoPagoId: 'debito', fondosOrigen: 'propios' } } };
    const own = ctx.buildAutoGastoLogisticaVenta(venta);
    assert.equal(own.financiamiento.montoFinanciero, 0); assert.equal(own.financiamiento.aportes[0].monto, 2.5);
    venta.logistica.gasto.fondosOrigen = 'financiero';
    const financed = ctx.buildAutoGastoLogisticaVenta(venta);
    assert.equal(financed.financiamiento.fuentes[0].monto, 2.5); assert.equal(financed.financiamiento.montoFinanciero, 100);
  });
  await test('sin inicio de fondos la operación anterior sigue disponible y no activa el protocolo', async () => {
    const b = { id: 'bac', nombre: 'bac', activo: true }, db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, data([b]));
    db.records.delete(`${root}/metadata/fondosCuentasControl`);
    const expense = { id: 'g1', cuentaBancoId: 'bac', fecha: '2026-12-09', monto: 100, financiamiento: { origen: 'propios' } };
    await ctx.commitEntries([entry(db, 'gastos', expense)]);
    assert.equal(db.records.has(`${root}/gastos/g1`), true);
    assert.equal(db.records.has(`${root}/metadata/fondosCuentasControl`), false);
  });
  await test('importes negativos o fuera de precisión no crean créditos ficticios', async () => {
    const b = bank(), db = memoryFirestore({ [bankPath('bac')]: b }), ctx = device(db, data([b]));
    assert.throws(() => ctx.getFondosPropiosMovimientos('cobros', { id: 'bad', cuentaBancoId: 'bac', fechaCobro: '2026-12-09', montoRecibidoReal: -100 }, b), /importe recibido/);
    assert.throws(() => ctx.buildFondosPropiosControl(b, [{ key: 'cobros:c1', fecha: '2026-12-09', moneda: 'NIO', monto: 0.001 }], 1), /requiere revisión/);
  });
  await test('las dos representaciones de reglas son idénticas y contienen la barrera de compatibilidad', async () => {
    const rules = fs.readFileSync(require('node:path').join(__dirname, '../FIRESTORE_RULES_KSA_PRACTIKA.rules'), 'utf8').trim();
    const embedded = source.split('const FIRESTORE_STARTUP_RULES_TEXT = `')[1].split('`;')[0].trim();
    assert.equal(embedded, rules); assert.match(rules, /compatibleFondosCommit\(collection\)/); assert.match(rules, /validFondosProtocol\(\)/);
    // Esta comparación no es una compilación ni una prueba del motor de reglas de Firestore.
  });
  process.stdout.write(`${passed} comprobaciones de integración aprobadas.\n`);
})().catch(error => { console.error(error); process.exitCode = 1; });
