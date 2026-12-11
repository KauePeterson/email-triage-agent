import test from "node:test";
import assert from "node:assert/strict";
import {
  extractDiscountPct,
  matchesInterests,
  scoreOpportunity,
} from "../src/opportunity.js";

test("opportunity: expirada → nível 1 automático, sem ponderação", () => {
  const r = scoreOpportunity({
    discountPct: 70,
    expiresToday: false,
    expiresSoon: false,
    relevant: true,
    expired: true,
  });
  assert.equal(r.level, 1);
  assert.equal(r.name, "Descartável");
});

test("opportunity: relevante + desconto alto + expira hoje → nível 5", () => {
  const r = scoreOpportunity({
    discountPct: 40,
    expiresToday: true,
    expiresSoon: false,
    relevant: true,
    expired: false,
  });
  assert.equal(r.level, 5);
  assert.equal(r.name, "Imperdível");
});

test("opportunity: desconto moderado, sem relevância nem urgência → nível 2", () => {
  const r = scoreOpportunity({
    discountPct: 25,
    expiresToday: false,
    expiresSoon: false,
    relevant: false,
    expired: false,
  });
  assert.equal(r.level, 2);
  assert.equal(r.name, "Fraca");
});

test("opportunity: sem nenhum sinal → nível 1", () => {
  const r = scoreOpportunity({
    discountPct: null,
    expiresToday: false,
    expiresSoon: false,
    relevant: false,
    expired: false,
  });
  assert.equal(r.level, 1);
});

test("opportunity: relevante + desconto moderado → nível 4", () => {
  const r = scoreOpportunity({
    discountPct: 30,
    expiresToday: false,
    expiresSoon: false,
    relevant: true,
    expired: false,
  });
  assert.equal(r.level, 4);
});

test("extractDiscountPct: pega o maior percentual do texto", () => {
  assert.equal(extractDiscountPct("Até 70% OFF, hoje 40% em SSDs"), 70);
  assert.equal(extractDiscountPct("Sem desconto aqui"), null);
});

test("matchesInterests: casa por substring, sem diferenciar maiúsculas", () => {
  assert.equal(matchesInterests("SSD NVMe 1TB em oferta", ["ssd", "gpu"]), true);
  assert.equal(matchesInterests("Camiseta em oferta", ["ssd", "gpu"]), false);
});
