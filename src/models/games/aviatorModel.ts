import mongoose, { Document, Model, Schema } from "mongoose";

export interface IAviatorBet extends Document {
    userId: mongoose.Types.ObjectId;

    betAmount: number;

    cashedOut: boolean;

    cashoutMultiplier?: number;

    payout: number;

    status: "pending" | "won" | "lost";

    willCrashAt: number;

    createdAt: Date;
    updatedAt: Date;
}

const aviatorBetSchema = new Schema<IAviatorBet>(
    {
        userId: {
            type: Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },

        betAmount: {
            type: Number,
            required: true,
            min: 1,
        },

        cashedOut: {
            type: Boolean,
            default: false,
        },

        cashoutMultiplier: Number,

        payout: {
            type: Number,
            default: 0,
        },

        status: {
            type: String,
            enum: ["pending", "won", "lost"],
            default: "pending",
        },

        willCrashAt: {
            type: Number,
            required: true
        }
    },
    {
        timestamps: true,
    }
);
// 
export const AviatorBetModel: Model<IAviatorBet> =
    mongoose.models.AviatorBet ||
    mongoose.model<IAviatorBet>(
        "AviatorBet",
        aviatorBetSchema
    );
