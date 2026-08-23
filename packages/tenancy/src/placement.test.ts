import { describe, expect, it } from "vitest";
import {
	type DatasourceCapacity,
	NoCapacityError,
	pickDatasource,
	pickDatasourceWithPin,
} from "./placement";

const ds = (over: Partial<DatasourceCapacity> & { id: string }): DatasourceCapacity => ({
	status: "active",
	acceptingNew: true,
	maxTenants: 300,
	tenantCount: 0,
	...over,
});

describe("pickDatasource", () => {
	it("escolhe o menos carregado", () => {
		expect(
			pickDatasource([
				ds({ id: "shard-01", tenantCount: 200 }),
				ds({ id: "shard-02", tenantCount: 12 }),
				ds({ id: "shard-03", tenantCount: 99 }),
			]),
		).toBe("shard-02");
	});

	it("empate é resolvido pelo id, não pela ordem que o banco devolveu", () => {
		const a = pickDatasource([ds({ id: "shard-02" }), ds({ id: "shard-01" })]);
		const b = pickDatasource([ds({ id: "shard-01" }), ds({ id: "shard-02" })]);
		expect(a).toBe("shard-01");
		expect(b).toBe("shard-01");
	});

	it.each([["draining" as const], ["readonly" as const], ["offline" as const]])(
		"ignora datasource com status %s",
		(status) => {
			expect(
				pickDatasource([
					ds({ id: "shard-01", status, tenantCount: 0 }),
					ds({ id: "shard-02", tenantCount: 250 }),
				]),
			).toBe("shard-02");
		},
	);

	it("ignora quem não aceita clínica nova, mesmo vazio", () => {
		expect(
			pickDatasource([
				ds({ id: "shard-01", acceptingNew: false, tenantCount: 0 }),
				ds({ id: "shard-02", tenantCount: 250 }),
			]),
		).toBe("shard-02");
	});

	it("o teto é exclusivo: 300 de 300 está cheio", () => {
		expect(
			pickDatasource([
				ds({ id: "shard-01", tenantCount: 300, maxTenants: 300 }),
				ds({ id: "shard-02", tenantCount: 299, maxTenants: 300 }),
			]),
		).toBe("shard-02");
	});

	it("sem ninguém elegível, é NoCapacityError", () => {
		expect(() =>
			pickDatasource([
				ds({ id: "shard-01", tenantCount: 300 }),
				ds({ id: "shard-02", acceptingNew: false }),
				ds({ id: "shard-03", status: "draining" }),
			]),
		).toThrow(NoCapacityError);
	});

	it("lista vazia também é NoCapacityError, não undefined", () => {
		expect(() => pickDatasource([])).toThrow(NoCapacityError);
	});

	it("o erro diz que não é incidente", () => {
		// Quem lê isso às duas da manhã precisa saber se acorda alguém.
		expect(() => pickDatasource([])).toThrow(/não é incidente/);
	});
});

describe("pickDatasourceWithPin", () => {
	const frota = [
		ds({ id: "shard-01", tenantCount: 5 }),
		ds({ id: "shard-02", tenantCount: 200 }),
		ds({ id: "shard-eu", tenantCount: 280 }),
	];

	it("respeita o pin mesmo com shard mais vazio disponível", () => {
		expect(pickDatasourceWithPin(frota, "shard-eu")).toBe("shard-eu");
	});

	it("pin em shard cheio não fura o teto", () => {
		expect(() =>
			pickDatasourceWithPin([ds({ id: "shard-eu", tenantCount: 300 })], "shard-eu"),
		).toThrow(NoCapacityError);
	});

	it("pin em shard drenando não fura o status", () => {
		expect(() =>
			pickDatasourceWithPin([ds({ id: "shard-eu", status: "draining" })], "shard-eu"),
		).toThrow(NoCapacityError);
	});

	it("pin inexistente não vira fallback silencioso", () => {
		expect(() => pickDatasourceWithPin(frota, "shard-marte")).toThrow(NoCapacityError);
	});
});
