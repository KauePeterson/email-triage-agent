import test from "node:test";
import assert from "node:assert/strict";
import { luhnValid, maskCardNumber, redact } from "../src/redact.js";

test("luhnValid: número de cartão válido passa", () => {
  // 4111 1111 1111 1111 é o cartão de teste clássico (Luhn OK).
  assert.equal(luhnValid("4111111111111111"), true);
  assert.equal(luhnValid("5500005555555559"), true);
});

test("luhnValid: número inválido falha", () => {
  assert.equal(luhnValid("4111111111111112"), false);
  assert.equal(luhnValid("1234567890123456"), false);
});

test("redact: cartão válido (16 dígitos, Luhn OK) é mascarado, mantendo os 4 últimos", () => {
  const out = redact("Seu cartão 4111 1111 1111 1111 foi aprovado.");
  assert.equal(out, "Seu cartão **** **** **** 1111 foi aprovado.");
});

test("redact: cartão contínuo sem espaços também é mascarado", () => {
  assert.equal(redact("cartão 4111111111111111"), "cartão ************1111");
});

test("redact: número de pedido de 16 dígitos com Luhn inválido NÃO é mascarado", () => {
  const out = redact("Seu pedido 1234567890123456 foi enviado.");
  assert.equal(out, "Seu pedido 1234567890123456 foi enviado.");
});

test("redact: telefone com DDD NÃO é mascarado", () => {
  const out = redact("Ligue para (81) 98765-4321 ou 81987654321.");
  assert.equal(out, "Ligue para (81) 98765-4321 ou 81987654321.");
});

test("redact: CPF é mascarado mantendo os 2 últimos dígitos", () => {
  assert.equal(
    redact("CPF do titular: 123.456.789-09"),
    "CPF do titular: ***.***.***-**",
  );
});

test("redact: CNPJ é mascarado", () => {
  assert.equal(
    redact("CNPJ: 12.345.678/0001-95"),
    "CNPJ: **.***.***/****-**",
  );
});

test("redact: código de verificação de 6 dígitos com rótulo é mascarado", () => {
  assert.equal(
    redact("Seu código de verificação: 483920"),
    "Seu código de verificação: ******",
  );
  assert.equal(redact("OTP 123456 para login"), "OTP: ****** para login");
});

test("redact: número solto de 6 dígitos sem rótulo NÃO é mascarado", () => {
  assert.equal(redact("Protocolo 483920 aberto."), "Protocolo 483920 aberto.");
});

test("maskCardNumber: número curto demais não é tocado", () => {
  assert.equal(maskCardNumber("1234 5678"), "1234 5678");
});
