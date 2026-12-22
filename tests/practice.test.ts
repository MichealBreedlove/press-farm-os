import { describe, expect, it } from "vitest";
import { departments, practiceHarvest, practiceReducer as act, practiceShift, ready } from "@/lib/practice";

type Shift = ReturnType<typeof practiceShift>;
const advance = (s: Shift) => act(s, { type: "advance" });
const add = (s: Shift) => act(s, { type: "add" });
const increase = (s: Shift) => act(s, { type: "increase" });
const check = (s: Shift, id: string) => act(s, { type: "check", id });
const all = (s: Shift) => s.portions.reduce((state, p) => check(state, p.id), s);
const firstHarvest = () => all(advance(add(practiceShift())));
const packing = () => advance(check(increase(firstHarvest()), "press-tomato"));

describe("self-contained practice shift", () => {
  it("adds a chef's line once, preserves independent orders and combines only matching crops", () => {
    const initial = practiceShift();
    expect(advance(initial)).toBe(initial);
    const adjusted = act(initial,{type:"adjust",id:"understudy-tomato",by:1});
    const updated = add(adjusted);
    expect(add(updated)).toBe(updated);
    expect(updated.portions).toHaveLength(5);
    expect(practiceHarvest(updated.portions, "es").find(r => r.name === "Tomates Sungold"))
      .toMatchObject({ total: 8, qtyByRestaurant: { PRESS:5, Understudy:3 } });
    expect(advance(updated).stage).toBe("harvest");
    expect(practiceShift()).toEqual(initial);
  });
  it("keeps the 5 lb already harvested and only reopens the extra 3 lb, even after undo", () => {
    const original = firstHarvest();
    expect(advance(original)).toBe(original);
    const changed = increase(original);
    expect(increase(changed)).toBe(changed);
    expect(ready(changed)).toBe(false);
    expect(changed.portions[0]).toMatchObject({ ordered: 8, picked: 5 });
    expect(changed.portions.slice(1)).toEqual(original.portions.slice(1));
    const checked = check(changed, "press-tomato");
    expect(ready(checked)).toBe(true);
    expect(check(checked, "press-tomato")).toEqual(changed);
  });
  it("distinguishes shorts, zero and extras, and requires rechecking any corrected count", () => {
    const packed = all(packing());
    expect(ready(packed)).toBe(true);
    const less = act(packed,{type:"adjust",id:"understudy-tomato",by:-1});
    expect(ready(less)).toBe(false);
    const extra = act(less,{type:"adjust",id:"press-tomato",by:1});
    expect(extra.portions.slice(0,2)).toMatchObject([{ordered:8,actual:9},{ordered:2,actual:1}]);
    const zero = act(extra,{type:"adjust",id:"understudy-tomato",by:-1});
    expect(act(zero,{type:"adjust",id:"understudy-tomato",by:-1}).portions[1].actual).toBe(0);
    expect(advance(zero)).toBe(zero);
  });
  it("requires every delivery, every verification and an independent name per department", () => {
    const delivery = advance(all(packing()));
    expect(advance(delivery)).toBe(delivery);
    const receiving = advance(departments.reduce((s,department) => act(s,{type:"deliver",department}), delivery));
    const sign = (s: Shift, name: string) => act(s,{type:"sign",department:"PRESS",name});
    expect(sign(receiving, "Alex Green")).toBe(receiving);
    const verified = all(receiving);
    for (const name of ["", "   ", "a".repeat(101)]) expect(sign(verified, name)).toBe(verified);
    const signed = sign(verified, " Alex Green ");
    expect(signed.signatures).toEqual({PRESS:"Alex Green"});
    expect(sign(signed, "Another Name")).toBe(signed);
    expect(check(signed, "press-tomato")).toEqual(signed);
    expect(signed.stage).toBe("receive");
    const done = departments.slice(1).reduce((s,department) => act(s,{type:"sign",department,name:"Alex Green"}),signed);
    expect(done.stage).toBe("done");
    expect(act(done, {type:"reset"})).toEqual(practiceShift());
  });
});
