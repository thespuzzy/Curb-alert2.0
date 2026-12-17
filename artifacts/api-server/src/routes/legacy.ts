import { Router, type RequestHandler } from "express";
import * as login from "../legacy/api/auth/login/route";
import * as register from "../legacy/api/auth/register/route";
import * as friends from "../legacy/api/friends/route";
import * as health from "../legacy/api/health/route";
import * as join from "../legacy/api/join/route";
import * as leaderboard from "../legacy/api/leaderboard/route";
import * as profile from "../legacy/api/profile/route";
import * as property from "../legacy/api/property/route";
import * as sync from "../legacy/api/sync/route";
import * as tutorial from "../legacy/api/tutorial/route";
import * as trade from "../legacy/api/trade/route";
import * as crews from "../legacy/api/crews/route";
import * as street from "../legacy/api/street/route";
import * as raid from "../legacy/api/raid/route";

type Handler = (request: Request) => Promise<Response>;

/** Transport adapter only: auth, transactions and replay stay in the handlers. */
export function adapt(handler: Handler): RequestHandler {
  return async (req, res, next) => {
    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      const request = new Request(new URL(req.originalUrl, "http://curb-alert.local"), {
        method: req.method,
        headers,
        ...(req.method !== "GET" && req.method !== "HEAD" && req.body !== undefined
          ? { body: JSON.stringify(req.body) } : {}),
      });
      const response = await handler(request);
      res.status(response.status);
      // Preserve force-dynamic route behavior for authenticated reads as well.
      res.setHeader("Cache-Control", "private, no-store");
      response.headers.forEach((value, key) => res.setHeader(key, value));
      res.send(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      next(error);
    }
  };
}

const router = Router();
router.post("/auth/login", adapt(login.POST));
router.post("/auth/register", adapt(register.POST));
router.get("/friends", adapt(friends.GET));
router.post("/friends", adapt(friends.POST));
router.patch("/friends", adapt(friends.PATCH));
router.delete("/friends", adapt(friends.DELETE));
router.get("/health", adapt(health.GET));
router.post("/join", adapt(join.POST));
router.get("/leaderboard", adapt(leaderboard.GET));
router.post("/profile", adapt(profile.POST));
router.post("/property", adapt(property.POST));
router.post("/sync", adapt(sync.POST));
router.post("/tutorial", adapt(tutorial.POST));
router.post("/trade", adapt(trade.POST));
router.post("/crews", adapt(crews.POST));
router.post("/street", adapt(street.POST));
router.post("/raid", adapt(raid.POST));
export default router;
