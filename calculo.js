/*
 * Mi presupuesto · módulo de cálculo único.
 * Todas las pantallas (y el email) sacan sus cifras de aquí, así nunca hay dos números distintos para lo mismo.
 *
 * Regla de oro de cada movimiento:
 *   · importe real (m.imp): lo que se mueve en la cuenta → saldos de las cuentas.
 *   · tu parte (m.parte):   lo que te cuesta a ti (en lo compartido, tu mitad) → plan, «te queda» y gráficas.
 *
 * «Te queda para gastar» = ingresos del ciclo
 *                          − todo el plan del mes (fijos + ahorro + variables), pagado o no
 *                          − lo que te pases del plan en cada categoría
 *                          − lo gastado fuera del plan (categorías sin plan o sin categoría).
 * Ejemplo: cobras 500, alquiler 200, comida 100 → 200. Si la comida llega a 120 → 180.
 *
 * «Te queda de verdad» (quedaReal) = saldo de las cuentas del día a día
 *                                   − lo que aún falta por pagar o apartar del plan del ciclo
 *                                     (en lo compartido con fondo, sobre el importe completo).
 * Cuenta también el dinero que traías de ciclos anteriores; «te queda» solo mira el dinero del ciclo.
 *
 * Sin dependencias: window.Calculo en el navegador, require() en Node (tests).
 * Movimientos con la forma interna de logica.js: { fecha, tipo, cat, imp, parte, estado, ... }.
 */
(function (raiz, fabrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabrica();
  else raiz.Calculo = fabrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const red = (x) => Math.round((Number(x) || 0) * 100) / 100;
  const PENDIENTE = ['Previsto', 'Por confirmar'];
  const AHORRO = 'Ahorro / inversión';
  const enCiclo = (m, c) => !!m.fecha && m.fecha >= c.inicio && m.fecha <= c.fin;
  /** Cuenta para el plan: confirmado o previsto (lo que va a pasar seguro). Lo anulado no existe. */
  const cuenta = (m) => m.estado === 'Confirmado' || PENDIENTE.indexOf(m.estado) !== -1;

  /** Las dos cifras de cada movimiento. */
  function importes(m) {
    const real = red(m.imp);
    const tuParte = m.tipo === 'Reintegro' ? 0 : red(m.parte == null ? m.imp : m.parte);
    return { real, tuParte };
  }
  /** Lo que un movimiento resta (o suma) a tu plan: tu parte en gastos, el importe en ingresos y ahorro. */
  const coste = (m) => (m.tipo === 'Gasto' ? importes(m).tuParte : red(m.imp));

  /**
   * categorias: [{ nombre, tipo: 'Gasto'|'Ingreso'|'Ahorro / inversión', grupo: 'fijo'|'variable'|'ahorro'|'ingreso', plan }]
   *   (plan = tu parte del mes)
   * movs: movimientos · c: { inicio, fin } del ciclo
   * Devuelve el número y su desglose línea a línea (lo que enseña «Ver cálculo»).
   */
  function teQueda(categorias, movs, c) {
    const delCiclo = (movs || []).filter((m) => enCiclo(m, c) && cuenta(m));
    const porCat = {};
    categorias.forEach((k) => { porCat[k.tipo + '|' + k.nombre] = k; });

    // Ingresos: los cobrados y los previstos de este ciclo (los reintegros no son ingresos: son tu parte que te devuelven)
    const ingresosLista = {};
    let ingresos = 0, ingresosPrevistos = 0;
    delCiclo.filter((m) => m.tipo === 'Ingreso').forEach((m) => {
      const k = m.cat || 'Otros ingresos';
      ingresosLista[k] = red((ingresosLista[k] || 0) + m.imp);
      ingresos += m.imp;
      if (m.estado !== 'Confirmado') ingresosPrevistos += m.imp;
    });

    // Lo hecho y lo previsto por categoría (gastos en tu parte, ahorro en importe)
    const uso = {};
    delCiclo.filter((m) => m.tipo === 'Gasto' || m.tipo === AHORRO).forEach((m) => {
      const k = m.tipo + '|' + (m.cat || '');
      const u = uso[k] || (uso[k] = { hecho: 0, previsto: 0, n: 0 });
      if (m.estado === 'Confirmado') u.hecho += coste(m); else u.previsto += coste(m);
      u.n++;
    });

    const grupos = { fijo: [], variable: [], ahorro: [] };
    const fuera = [];
    categorias.forEach((k) => {
      if (k.tipo !== 'Gasto' && k.tipo !== AHORRO) return;
      const u = uso[k.tipo + '|' + k.nombre] || { hecho: 0, previsto: 0, n: 0 };
      const plan = red(k.plan);
      const gastado = red(u.hecho + u.previsto);
      const linea = { cat: k.nombre, plan, gastado, hecho: red(u.hecho), previsto: red(u.previsto),
        queda: red(Math.max(0, plan - gastado)), pasado: red(Math.max(0, gastado - plan)) };
      if (k.tipo === AHORRO) grupos.ahorro.push(linea);
      else if (plan > 0) (k.grupo === 'variable' ? grupos.variable : grupos.fijo).push(linea);
      else if (gastado > 0) fuera.push({ cat: k.nombre, gastado });
    });
    // Gastos sin categoría o de una categoría que ya no está
    Object.keys(uso).forEach((key) => {
      if (porCat[key]) return;
      const [tipo, cat] = key.split('|');
      const u = uso[key], gastado = red(u.hecho + u.previsto);
      if (tipo === 'Gasto' && gastado > 0) fuera.push({ cat: cat || 'Sin categoría', gastado });
      if (tipo === AHORRO && gastado > 0) grupos.ahorro.push({ cat: cat || 'Sin categoría', plan: 0, gastado, hecho: red(u.hecho), previsto: red(u.previsto), queda: 0, pasado: gastado });
    });

    const suma = (l, campo) => red(l.reduce((s, x) => s + x[campo], 0));
    const resumenGrupo = (l) => ({ plan: suma(l, 'plan'), gastado: suma(l, 'gastado'), queda: suma(l, 'queda'), pasado: suma(l, 'pasado'), lineas: l });
    const fijos = resumenGrupo(grupos.fijo), variables = resumenGrupo(grupos.variable);
    const ahorro = resumenGrupo(grupos.ahorro);
    // El ahorro se mira junto: si un mes mueves más a una hucha y menos a otra, no te has pasado
    ahorro.pasado = red(Math.max(0, ahorro.gastado - ahorro.plan));
    const fueraPlan = { total: suma(fuera, 'gastado'), lineas: fuera };
    const pasado = red(fijos.pasado + variables.pasado + ahorro.pasado);
    const planTotal = red(fijos.plan + variables.plan + ahorro.plan);
    const total = red(ingresos - planTotal - pasado - fueraPlan.total);
    return {
      ingresos: red(ingresos), ingresosPrevistos: red(ingresosPrevistos),
      ingresosLista: Object.keys(ingresosLista).map((k) => ({ cat: k, imp: ingresosLista[k] })),
      fijos, variables, ahorro, pasado, fueraPlan, planTotal,
      /** Lo que aún puedes gastar dentro de tus categorías variables (ya está descontado del total). */
      quedanVariables: variables.queda,
      total,
    };
  }

  /**
   * Lo que te queda de verdad: lo que tienes en las cuentas del día a día menos lo que aún falta
   * por pagar o apartar del plan. Lo ya pagado ya ha salido del saldo, así que solo resta lo pendiente.
   * En lo compartido, si la otra persona ya te ha pasado su parte de una categoría, ese dinero está en
   * tu saldo y tú pagas el gasto entero: lo que falta se cuenta sobre el fondo completo (tu plan + lo que
   * te pasaron) menos lo que ha salido de tus cuentas, no sobre tu mitad.
   * q: resultado de teQueda · cuentas: [{ nombre, rol, saldo }] · comp: resultado de compartidos (opcional).
   */
  function quedaReal(q, cuentas, comp) {
    const diario = (cuentas || []).filter((a) => a.rol === 'dia_a_dia');
    const disponible = red(diario.reduce((s, a) => s + (Number(a.saldo) || 0), 0));
    const porCat = {};
    ((comp && comp.cats) || []).forEach((k) => { porCat[k.cat] = k; });
    // Una línea por categoría en importe real: presupuesto (lo que pasará por tus cuentas) y lo ya pagado
    const linea = (l, grupo) => {
      const k = porCat[l.cat];
      if (k && k.aportado > 0) {
        const pagado = red(l.hecho + (k.total - k.tuParte) - k.pagadoOtros);
        const plan = red(l.plan + k.aportado);
        return { cat: l.cat, grupo, plan, pagado, falta: red(Math.max(0, plan - pagado)), fondo: true };
      }
      return { cat: l.cat, grupo, plan: l.plan, pagado: l.hecho, falta: red(Math.max(0, l.plan - l.hecho)), fondo: false };
    };
    const lineas = q ? [].concat(q.fijos.lineas.map((l) => linea(l, 'fijo')), q.variables.lineas.map((l) => linea(l, 'variable'))) : [];
    const suma = (g) => red(lineas.filter((l) => l.grupo === g).reduce((s, l) => s + l.falta, 0));
    const fijos = suma('fijo'), variables = suma('variable');
    // El ahorro se mira junto, como en teQueda
    const ahorro = q ? red(Math.max(0, q.ahorro.plan - q.ahorro.lineas.reduce((s, x) => s + x.hecho, 0))) : 0;
    const pendiente = red(fijos + variables + ahorro);
    return { cuentas: diario.map((a) => a.nombre), disponible, pendiente, lineas,
      pendientes: { fijos, variables, ahorro }, total: red(disponible - pendiente) };
  }

  /** Gasto por categoría en tu parte (para gráficas): solo lo confirmado del ciclo. */
  function gastoPorCategoria(movs, c) {
    const out = {};
    (movs || []).forEach((m) => {
      if (m.tipo !== 'Gasto' || m.estado !== 'Confirmado' || !enCiclo(m, c)) return;
      const k = m.cat || 'Sin categoría';
      out[k] = red((out[k] || 0) + importes(m).tuParte);
    });
    return out;
  }

  return { red, importes, coste, teQueda, quedaReal, gastoPorCategoria };
});
