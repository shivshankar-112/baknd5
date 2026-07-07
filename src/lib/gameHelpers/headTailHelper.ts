import { randomInt } from "crypto";

type props = {
    choice: "heads" | "tails";
    amount: number;
    winChance?: number;
}
export function generateHeadTailResult({ choice, amount, winChance = 1 }: props) {
    const random = randomInt(0, 1_000_000) / 1_000_000;

    const probability =
        amount > 1000 ? 0.2 :
            amount > 500 ? 0.3 :
                amount > 200 ? 0.4 :
                    0.5;

    const win = random < probability * winChance;

    return win
        ? choice
        : choice === "heads"
            ? "tails"
            : "heads";
}
let r = generateHeadTailResult({ choice: "heads", amount: 400, winChance: 1 })
console.log(r);