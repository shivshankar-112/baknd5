import {
    IColorPredictionRound,
    IColorPredictionBet,
} from "../../models/games/colorPrediction";

export function generateColorResult(
    bets: IColorPredictionBet[],
    round: IColorPredictionRound
): {
    winningColor: "red" | "green" | "violet";
    winningSize: "small" | "big";
    winningNumber: number;
} {
    if (bets.length === 0) {
        const winningColor = Math.random() < 0.45 ? "red" : Math.random() < 0.9 ? "green" : "violet";
        const winningSize = Math.random() < 0.5 ? "small" : "big";
        const winningNumber = Math.floor(Math.random() * 10);

        return {
            winningColor,
            winningSize,
            winningNumber,
        };
    }

    const colorTotals = {
        red: 0,
        green: 0,
        violet: 0,
    };

    const sizeTotals = {
        small: 0,
        big: 0,
    };

    const numberTotals = Array(10).fill(0);

    for (const bet of bets) {
        if (bet.color) {
            colorTotals[bet.color] += bet.amount;
        }

        if (bet.size) {
            sizeTotals[bet.size] += bet.amount;
        }

        if (bet.number !== undefined && bet.number !== null) {
            numberTotals[bet.number] += bet.amount;
        }
    }

    const winningColor = (Object.entries(colorTotals).reduce((a, b) =>
        a[1] <= b[1] ? a : b
    )[0]) as "red" | "green" | "violet";

    const winningSize = (Object.entries(sizeTotals).reduce((a, b) =>
        a[1] <= b[1] ? a : b
    )[0]) as "small" | "big";

    let winningNumber = 0;
    let smallestNumberBet = numberTotals[0];

    for (let i = 1; i < 10; i++) {
        if (numberTotals[i] < smallestNumberBet) {
            smallestNumberBet = numberTotals[i];
            winningNumber = i;
        }
    }

    return {
        winningColor,
        winningSize,
        winningNumber,
    };
}