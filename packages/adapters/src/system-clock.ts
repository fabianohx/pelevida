import type { Clock } from "@pelevia/ports";

export const systemClock: Clock = {
	now: () => new Date(),
	timeZone: "America/Sao_Paulo",
};
