import { FastifyReply, FastifyRequest } from "fastify";
import { AviatorBetModel } from "../../models/games/aviatorModel";
import { ApiError, successResponse } from "../../utils/apiUtils";
import { WalletModel } from "../../models/walletModel";
// import { aviatorState } from "../../utils/gameEngines/aviatorEngine";
import { generateAviatorResult } from "../../lib/gameHelpers/aviatorHelper";


export const placeAviatorBet = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  const { userId } = request.user as any;

  const { amount } = request.body as any;


  const wallet = await WalletModel.findOneAndUpdate(
    {
      userId: userId,
      balance: { $gte: amount },
    },
    {
      $inc: {
        balance: -amount,
      },
    },
    {
      returnDocument: "after",
    }
  );

  if (!wallet) {
    throw new ApiError("Insufficient balance", 400);
  }

  const result = await generateAviatorResult({ userId, amount });
  const bet = await AviatorBetModel.create({
    userId: userId,
    betAmount: amount,
    willCrashAt: result.multiplier
  });

  return reply.send(
    successResponse("Bet placed", bet)
  );
};

export const cashout = async (
  request: FastifyRequest,
  reply: FastifyReply
) => {
  const user = request.user as any;
  const { roundId, cashOutAt } = request.body as any;

  const bet = await AviatorBetModel.findOne({
    _id: roundId,
    userId: user.userId,
    status: "pending",
    cashedOut: false,
  });

  if (!bet) {
    throw new ApiError(
      "Bet not found",
      404
    );
  }

  console.log(bet, "bet info ------------------- ");
  if (cashOutAt > bet.willCrashAt) throw new ApiError("Invalid attempt !", 400)
  const payout = Number(cashOutAt) * bet.betAmount;

  bet.cashedOut = true;
  bet.cashoutMultiplier = cashOutAt;

  bet.payout = payout;
  bet.status = "won";

  await bet.save();

  await WalletModel.updateOne(
    {
      userId: user.userId,
    },
    {
      $inc: {
        balance: payout,
      },
    }
  );

  return reply.send(
    successResponse("Cashed out", bet)
  );
};

export const crashBet = async (request: FastifyRequest, reply: FastifyReply) => {
  const { userId } = request.user as any;
  const { betId } = request.body as any;

  const bet = await AviatorBetModel.findOneAndUpdate({
    _id: betId,
    status: "pending",
    cashedOut: false
  }, {
    $set: {
      status: "lost",
      payout: 0
    }
  })

  if (!bet) throw new ApiError("Bet not found!", 404);

  reply.send(successResponse("updated bet", null))
}

