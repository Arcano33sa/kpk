/* Prueba integral local: usa perfil temporal y datos ficticios; bloquea red externa. No instala dependencias. */
const fs=require('fs'),pathLib=require('path'),assert=require('assert/strict');
const {chromium}=require(process.env.KPK_PLAYWRIGHT_PATH || '/Users/juanguadamuz/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const root=pathLib.resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const ctx=await browser.newContext({serviceWorkers:'block'});const errors=[],external=[];
 const handleRoute=async route=>{
  const u=new URL(route.request().url());if(u.origin!=='http://kpk.test'){external.push(u.origin);return route.abort();}
  const path=u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname),file=root+path;
  if(path.includes('..'))return route.abort();
  if(path==='/firebase-config.js')return route.fulfill({body:'',contentType:'text/javascript'});
  if(!file.startsWith(root+'/')||!fs.existsSync(file))return route.abort();
  let body=fs.readFileSync(file);
  if(path==='/app.js'){
   body=body.toString().replace('  KSAFirebaseAdapter.initFirebase();','').replace('  initPreparedAccessScreen();','').replace('  setupPwaUpdateListeners();','');
   body=body.replace('    async function commitFinanciamientoEntries(entries, context) {','    window.__cloudFunds=commitFinanciamientoEntries;\n    window.__buildWrite=buildSessionChangeWrite;\n    async function commitFinanciamientoEntries(entries, context) {');
   body=body.replace('  bindRouteScrollShield();',`window.__t={fxSave:saveTipoCambioFinanciero,workbook:buildExcelWorkbookForPeriod,zip:buildXlsxZip,bank:bancoResumen,fxTab:()=>{financieroState.tab='monedas';renderRoute();},data:()=>JSON.parse(JSON.stringify(appData)),set:d=>{appData=normalizeData(d);saveData(appData);},initial:createInitialData,funds:getPrestamoFondos,normalize:normalizeData,validate:validateJsonBackupPayload,backup:buildJsonBackupPayload,apply:applyJsonBackupPayload,localApply:applyLocalJsonBackupToDevice,messages:()=>({compras:proveedoresState.message,pagos:pagosState.message}),principal:getCuentaPrincipalSaldo,selection:fondosSeleccion,snapshotErrors:validateFinanciamientoSnapshot,validateFunding:validateFinanciamientoPago,summary:buildResumenTableroSummary,pending:getPendingSessionChanges,
    purchaseForm:(record=null,draft=null)=>{viewRoot.innerHTML=renderCompraProveedorForm(record,getActiveCatalogRecords('proveedores'),false,draft);bindViewActions();},
    paymentForm:(id,editing='')=>{const compra=appData.comprasProveedores.find(c=>c.id===id);viewRoot.innerHTML=editing?renderPagoProveedorEditForm(appData.pagosProveedores.find(p=>p.id===editing),getActiveCatalogRecords('metodosPago'),getActiveCatalogRecords('cuentasBancos')):renderPagoProveedorForm(compra,[compra],getActiveCatalogRecords('metodosPago'),getActiveCatalogRecords('cuentasBancos'),false);bindViewActions();},
    savePurchase:saveCompraProveedorRecord,savePayment:savePagoProveedorRecord,togglePurchase:toggleCompraProveedorRecord,annulPayment:annulPagoProveedorRecord,auto:buildAutoPagoCompraContado,annulLoan:annulPrestamoFinanciero,saveLoan:savePrestamoFinanciero,refresh:renderRoute,prepared:buildPreparedCloudImport,cloudImport:buildCloudImportSnapshot,clearPending:()=>{sessionChangeQueue=[];}};\n  bindRouteScrollShield();`);
  }
  return route.fulfill({body,contentType:(path.endsWith('.js')||path.endsWith('.mjs'))?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.html')?'text/html':'application/octet-stream'});
 };
 await ctx.route('**/*',handleRoute);
 const page=await ctx.newPage(),startupWarnings=[];page.setDefaultTimeout(6000);page.on('console',message=>{if(message.text().includes('se reinició la estructura'))startupWarnings.push(message.text());});page.on('pageerror',e=>{errors.push(e.message);console.log('PAGEERROR',e.message);});
 await page.goto('http://kpk.test/#financiero');await page.waitForFunction(()=>!!window.__t);

 page.on('dialog',d=>d.accept('Prueba E4'));
 const data=()=>page.evaluate(()=>__t.data());
 const balance=()=>page.evaluate(()=>__t.principal().saldo);
 async function fixture(){await page.evaluate(()=>{
  const d=__t.initial();
  d.proveedores=[{id:'provider',nombre:'Proveedor E4 ficticio',activo:true,condicionPago:'Crédito',diasCredito:30}];
  d.metodosPago=[{id:'cash',nombre:'Efectivo',activo:true},{id:'transfer',nombre:'Transferencia',activo:true}];
  d.cuentasBancos=[{id:'main',nombre:'BAC C$ Débito KLM',tipo:'Transferencia',metodosHabilitados:['Transferencia'],activo:true,propiosPrincipal:{version:1,saldoInicial:0,iniciadoAt:'2026-12-12T12:00:00Z',cobrosAnteriores:[],egresosAnteriores:[]}},{id:'fin',nombre:'Banco Financiero E4',tipo:'Transferencia',metodosHabilitados:['Transferencia'],activo:true}];
  d.prestamosFinancieros=[{id:'loan',acreedor:'Banco ficticio',referencia:'PRESTAMO-E4',moneda:'NIO',fechaDesembolso:'2026-12-01',capitalDesembolsado:12000,netoRecibido:12000,cargosRetenidos:0,cuentaBancoId:'fin',activo:true,ventaIds:[]}];
  __t.set(d);__t.refresh();
 });}
 async function purchase({amount=20000,condition='Contado',id='',finance=false}={}){
  await page.evaluate(({amount,condition,id})=>__t.purchaseForm(id?__t.data().comprasProveedores.find(c=>c.id===id):null,{proveedorId:'provider',fechaCompra:'2026-12-09',condicionPagoSnapshot:condition,facturasRelacionadas:[{id:'fact-'+amount,numero:'FACT-'+amount,monto:amount,pendienteMonto:false}]}),{amount,condition,id});
  await page.locator('[name="condicionCompra"]').selectOption(condition);
  if(condition==='Contado'){
   await page.locator('[name="metodoPagoContadoId"]').selectOption('transfer');
   await page.locator('[name="bancoPagoContadoId"]').selectOption('main');
   assert.equal(await page.locator('[name="fondosFinancieroCuenta"]').inputValue(),'');
   assert(!await page.locator('[data-own-section]').isVisible());
   if(finance){const value=await page.evaluate(()=>__t.selection('cuenta','fin','NIO'));await page.locator('[name="fondosFinancieroCuenta"]').selectOption(value);}
  }
  if(id){await page.locator('[data-factura-proveedor-monto]').first().focus();await page.locator('[data-factura-proveedor-monto]').first().fill(String(amount));}
  await page.locator('[data-compra-form]').evaluate(form=>__t.savePurchase(form));
 }
 let count=0;const ok=name=>{count++;console.log('OK',name);};
 try{
 await fixture();await purchase();let d=await data();
 assert.equal(d.comprasProveedores.length,1);assert.equal(d.pagosProveedores.length,1);
 const id=d.comprasProveedores[0].id,auto=d.pagosProveedores[0].id;
 assert.equal(d.comprasProveedores[0].saldoPorPagar,0);assert.equal(d.pagosProveedores[0].cuentaBancoId,'main');assert.equal(d.pagosProveedores[0].fechaPago,'2026-12-09');assert.equal(d.pagosProveedores[0].financiamiento.usaFinanciero,false);assert.equal(await balance(),0);
 ok('Compra contado del 9/12 anterior al ajuste, BAC y saldo financiero cero');
 await purchase({amount:21000,id});d=await data();assert.equal(d.pagosProveedores.length,1);assert.equal(d.pagosProveedores[0].id,auto);assert.equal(d.pagosProveedores[0].montoPagado,21000);assert.equal(await balance(),0);ok('Editar compra conserva pago único y elección sin Financiero');
 await page.reload();await page.waitForFunction(()=>!!window.__t);d=await data();assert.equal(d.pagosProveedores[0].id,auto);assert.equal(d.pagosProveedores[0].financiamiento.usaFinanciero,false);assert.equal(await balance(),0);ok('Recarga conserva IDs, cuenta y elección');
 await page.evaluate(id=>__t.togglePurchase(id),id);d=await data();assert.equal(d.comprasProveedores[0].activo,false);assert.equal(d.pagosProveedores[0].activo,false);assert.equal(await balance(),0);ok('Anular compra anula su pago sin mover saldo');
 await fixture();await purchase({condition:'Crédito'});d=await data();assert.equal(d.comprasProveedores.length,1);assert.equal(d.pagosProveedores.length,0);const credit=d.comprasProveedores[0].id;
 await page.evaluate(id=>__t.paymentForm(id),credit);
 await page.locator('[name="fechaPago"]').fill('2026-12-09');await page.locator('[name="montoPagado"]').focus();await page.locator('[name="montoPagado"]').fill('5000');await page.locator('[name="metodoPagoId"]').selectOption('transfer');
 assert(await page.locator('[name="cuentaBancoId"]').isVisible());await page.locator('[name="cuentaBancoId"]').selectOption('main');assert(!await page.locator('[data-own-section]').isVisible());
 await page.locator('[data-pago-form]').evaluate(form=>__t.savePayment(form));d=await data();assert.equal(d.pagosProveedores.length,1);assert.equal(d.comprasProveedores[0].saldoPorPagar,15000);assert.equal(d.pagosProveedores[0].cuentaBancoId,'main');assert.equal(await balance(),0);ok('Compra a crédito y abono posterior sin Financiero actualizan deuda');
 const manual=d.pagosProveedores[0].id;await page.evaluate(({credit,manual})=>__t.paymentForm(credit,manual),{credit,manual});await page.locator('[name="montoPagado"]').focus();await page.locator('[name="montoPagado"]').fill('6000');await page.locator('[data-pago-form]').evaluate(form=>__t.savePayment(form));d=await data();assert.equal(d.pagosProveedores.length,1);assert.equal(d.comprasProveedores[0].saldoPorPagar,14000);assert.equal(await balance(),0);ok('Editar abono mantiene cuenta y actualiza saldo proveedor');
 await page.evaluate(id=>__t.annulPayment(id),manual);d=await data();assert.equal(d.pagosProveedores[0].activo,false);assert.equal(d.comprasProveedores[0].saldoPorPagar,20000);assert.equal(await balance(),0);ok('Anular abono restaura deuda sin movimientos financieros');
 await fixture();await purchase({amount:10000,finance:true});d=await data();assert.equal(d.comprasProveedores.length,1);assert.equal(await page.evaluate(()=>__t.funds('loan').disponibles),2000);assert.equal(await balance(),0);ok('Financiero seleccionado consume los fondos correspondientes');
 const finid=d.comprasProveedores[0].id;await page.evaluate(id=>__t.purchaseForm(__t.data().comprasProveedores.find(c=>c.id===id)),finid);await page.locator('[name="fondosFinancieroCuenta"]').selectOption('');await page.locator('[name="bancoPagoContadoId"]').selectOption('main');await page.locator('[data-compra-form]').evaluate(form=>__t.savePurchase(form));assert.equal(await page.evaluate(()=>__t.funds('loan').disponibles),12000);assert.equal(await balance(),0);ok('Cambiar compra a No usar Financiero libera aplicación local');
 await fixture();await purchase({finance:true});d=await data();assert.equal(d.comprasProveedores.length,0);assert.equal(d.pagosProveedores.length,0);ok('Financiero insuficiente sigue exigiendo cubrir el faltante');
 assert.equal(external.length,0,JSON.stringify(external));assert.deepEqual(errors,[]);
 console.log(`${count} casos de navegador E4 aprobados. Cero solicitudes externas y cero errores de página.`);
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1)});
