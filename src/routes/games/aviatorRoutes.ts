import { FastifyInstance } from "fastify";
import { cashout, crashBet, placeAviatorBet } from "../../controllers/games/aviatorController";

export default async function aviatorRoutes(fastify:FastifyInstance) {
    fastify.post("/place-bet", {preHandler:[fastify.authenticate]},placeAviatorBet );

    fastify.post("/cashout",{preHandler:[fastify.authenticate]}, cashout);

    fastify.post("/crash", {preHandler: [fastify.authenticate]}, crashBet);
}1