import { describe, expect, test } from "vitest";
import { MouseReportFilter } from "../../../src/keyboard/mouse-report-filter.js";

describe("MouseReportFilter", () => {
	test("swallows a complete SGR mouse report", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0;20;5M")).toBe(true);
	});

	test("swallows a release report ending in lowercase m", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0;20;5m")).toBe(true);
	});

	test("swallows a wheel report", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<64;20;5M")).toBe(true);
	});

	test("swallows a report split across stdin chunks", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0;20")).toBe(true); // first chunk, no terminator yet
		expect(filter.consume(";5M")).toBe(true); // rest completes the report
		expect(filter.consume("a")).toBe(false); // filter reset, normal input passes
	});

	test("lets normal keyboard input through", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("a")).toBe(false);
		expect(filter.consume("")).toBe(false);
		expect(filter.consume("[")).toBe(false); // a lone [ typed by the user
	});

	test("releases input that can no longer be part of a report", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0;20;5")).toBe(true); // a plausible report prefix
		// "x..." cannot continue a report — it must pass through, not be eaten.
		expect(filter.consume("x".repeat(40))).toBe(false);
		expect(filter.consume("a")).toBe(false); // and the filter is reset
	});

	test("releases normal keys after a pasted [< fragment", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<3")).toBe(true); // looks like a report start
		expect(filter.consume("a")).toBe(false); // not a continuation → passes
		expect(filter.consume("b")).toBe(false); // filter state is reset
	});

	test("keeps buffering chunks that can still extend a report", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0")).toBe(true);
		expect(filter.consume(";20")).toBe(true);
		expect(filter.consume(";5m")).toBe(true); // completes the release report
		expect(filter.consume("a")).toBe(false);
	});

	test("releases an M/m keystroke while a fragment is buffered", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<3")).toBe(true); // looks like a report start
		// `[<3M` is not a report — the terminator needs the two coordinates.
		expect(filter.consume("M")).toBe(false);
		expect(filter.consume("m")).toBe(false);
	});

	test("lets an empty-input special key through while a fragment is buffered", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0;20")).toBe(true); // half a report
		expect(filter.consume("")).toBe(false); // a special key with no text
		expect(filter.consume(";5M")).toBe(true); // the fragment still completes
	});

	test("keeps waiting for the remainder after an empty-input event", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0;20;")).toBe(true);
		expect(filter.consume("")).toBe(false);
		expect(filter.consume("")).toBe(false); // repeated special keys keep passing
		expect(filter.consume("5M")).toBe(true); // and the report is still swallowed
		expect(filter.consume("a")).toBe(false);
	});

	test("drops a stale fragment when a new report starts", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0;20;")).toBe(true); // stale half report
		expect(filter.consume("[<0;21;5M")).toBe(true); // a new report is recognized
		expect(filter.consume("a")).toBe(false); // filter reset
	});

	test("buffers a new split report instead of releasing its first fragment", () => {
		const filter = new MouseReportFilter();
		expect(filter.consume("[<0;20;")).toBe(true);
		expect(filter.consume("[<0;21;")).toBe(true); // a new report, still incomplete
		expect(filter.consume("5M")).toBe(true); // its remainder joins it
		expect(filter.consume("a")).toBe(false);
	});
});
