import mongoose from "mongoose";
import { getIO } from "../../socket";
import {
  ColorPredictionBetModel,
  ColorPredictionRoundModel,
  IColorPredictionRound,
} from "../../models/games/colorPrediction";
import { WalletModel } from "../../models/walletModel";
import { generateColorResult } from "../../lib/gameHelpers/colorHelper";

const ROUND_DELAY = 5;
const ROUND_DURATION = 60;
const LOCK_SECONDS = 5;
const MULTIPLIERS = {
  color: 2,
  number: 3,
  size: 1.5,
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function randomNumber(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export async function createRound(roundNumber: number) {
  const startTime = new Date(Date.now() + ROUND_DELAY * 1000);
  const endTime = new Date(startTime.getTime() + ROUND_DURATION * 1000);

  return ColorPredictionRoundModel.create({
    roundNumber,
    status: "betting",
    startTime,
    endTime,
  });
}

export async function declareResultFun(
  round: IColorPredictionRound,
  viaAdmin: boolean,
  options?: any
) {
  let number: number;
  let color: "red" | "green" | "violet";
  let size: "small" | "big";


  const bets = await ColorPredictionBetModel.find({
    roundId: round._id,
  }).lean();

  const { winningColor, winningSize, winningNumber } = generateColorResult(bets, round);

  if (viaAdmin) {
    number = options.number;
    color = options.color;
    size = options.size;
  } else {
    number = winningNumber;
    size = winningSize; 
    color = winningColor;
  }

  const walletOps: any[] = [];
  const betOps: any[] = [];

  for (const bet of bets) {
    let winAmount = 0;

    if (bet.color === color)
      winAmount += color === "violet" ? bet.amount * MULTIPLIERS.color : bet.amount * MULTIPLIERS.color;

    if (bet.number === number) winAmount += bet.amount * MULTIPLIERS.number;

    if (bet.size === size) winAmount += bet.amount * MULTIPLIERS.size;

    betOps.push({
      updateOne: {
        filter: { _id: bet._id },
        update: {
          $set: {
            status: winAmount > 0 ? "won" : "lost",
            winAmount,
          },
        },
      },
    });

    walletOps.push({
      updateOne: {
        filter: { userId: bet.userId },
        update: {
          $inc: {
            balance: winAmount,
            lockedBalance: -bet.amount,
          },
        },
      },
    });
  }

  const session = await mongoose.startSession();

  try {
    session.startTransaction();

    await ColorPredictionRoundModel.updateOne(
      { _id: round._id },
      {
        $set: {
          status: "result",
          result: {
            number,
            color,
            size,
          },
        },
      },
      { session }
    );

    if (walletOps.length)
      await WalletModel.bulkWrite(walletOps, { session });

    if (betOps.length)
      await ColorPredictionBetModel.bulkWrite(betOps, { session });

    await session.commitTransaction();

    return {
      number,
      color,
      size,
    };
  } catch (e) {
    await session.abortTransaction();
    throw e;
  } finally {
    session.endSession();
  }
}

export async function startColorPredictionEngine() {
  const io = getIO();

  while (true) {
    try {
      let round = await ColorPredictionRoundModel.findOne({
        status: "betting",
      });

      if (!round) {
        const last = await ColorPredictionRoundModel.findOne().sort({
          roundNumber: -1,
        });

        round = await createRound(last ? last.roundNumber + 1 : 100);
      }

      io.emit("color:new-round", {
        id: round._id,
        roundNumber: round.roundNumber,
        startTime: round.startTime,
        endTime: round.endTime,
      });

      let locked = false;

      while (true) {
        const left = Math.max(
          0,
          Math.ceil(
            (round.endTime.getTime() - Date.now()) / 1000
          )
        );

        io.emit("color:timer", {
          roundId: round._id,
          roundNumber: round.roundNumber,
          timeLeft: left,
        });

        if (!locked && left <= LOCK_SECONDS) {
          locked = true;
          io.emit("color:locked", {
            roundId: round._id,
          });
        }

        if (left <= 0) break;

        await sleep(1000);
      }

      io.emit("color:revealing", {
        roundId: round._id,
      });

      const processing = await ColorPredictionRoundModel.findOneAndUpdate(
        {
          _id: round._id,
          status: "betting",
        },
        {
          $set: {
            status: "processing",
          },
        },
        {
          new: true,
        }
      );

      if (!processing) continue;

      const result = await declareResultFun(processing, false);

      io.emit("color:result", {
        roundId: processing._id,
        roundNumber: processing.roundNumber,
        result,
      });

      const next = await createRound(processing.roundNumber + 1);

      await sleep(ROUND_DELAY * 1000);
      io.emit("color:new-round", {
        id: next._id,
        roundNumber: next.roundNumber,
        startTime: next.startTime,
        endTime: next.endTime,
      });
    } catch (err) {
      console.error("Color Engine:", err);
      await sleep(5000);
    }
  }
}
