import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET,
  CODE_PATTERN,
  NAME_MAX,
  cleanName,
  normalizeCode,
  parseClientMsg,
} from "../src/net/protocol";

describe("online protocol", () => {
  it("room code alphabet has no look-alike letters", () => {
    for (const bad of ["I", "L", "O", "0", "1"]) expect(CODE_ALPHABET).not.toContain(bad);
    expect(CODE_PATTERN.test("CFBT")).toBe(true);
    expect(CODE_PATTERN.test("CFBO")).toBe(false);
    expect(CODE_PATTERN.test("CFB")).toBe(false);
  });

  it("normalizes typed or pasted codes", () => {
    expect(normalizeCode(" cf-bt ")).toBe("CFBT");
    expect(normalizeCode("abcdefg")).toBe("ABCD");
    expect(normalizeCode("o0il")).toBe("");
  });

  it("cleans player names", () => {
    expect(cleanName("  Sam   Bo  ")).toBe("Sam Bo");
    expect(cleanName("<script>")).toBe("script");
    expect(cleanName("")).toBe("Bro");
    expect(cleanName(42)).toBe("Bro");
    expect(cleanName("x".repeat(40)).length).toBe(NAME_MAX);
  });

  it("parses only well-formed client messages", () => {
    expect(parseClientMsg('{"t":"hello","name":"Sam","characterId":"lawyer-vd"}')).toEqual({
      t: "hello",
      name: "Sam",
      characterId: "lawyer-vd",
    });
    expect(parseClientMsg('{"t":"pick","characterId":"bin"}')).toEqual({ t: "pick", characterId: "bin" });
    expect(parseClientMsg("not json")).toBeNull();
    expect(parseClientMsg('{"t":"pick","characterId":"../etc"}')).toBeNull();
    expect(parseClientMsg('{"t":"nuke"}')).toBeNull();
  });
});
