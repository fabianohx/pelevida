import { describe, expect, it } from "vitest";
import { systemClock } from "./system-clock";

describe("systemClock", () => {
	it("opera em America/Sao_Paulo", () => {
		expect(systemClock.timeZone).toBe("America/Sao_Paulo");
	});

	it("devolve o instante atual", () => {
		const antes = Date.now();
		const agora = systemClock.now().getTime();
		expect(agora).toBeGreaterThanOrEqual(antes);
	});
});
