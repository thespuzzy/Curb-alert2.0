import {
  pgTable,
  serial,
  text,
  integer,
  real,
  jsonb,
  timestamp,
  boolean,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const players = pgTable(
  "players",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    token: text("token").notNull(),
    passwordHash: text("password_hash"),
    look: jsonb("look"),
    season: text("season").notNull(),
    x: real("x").notNull().default(0),
    y: real("y").notNull().default(0),
    angle: real("angle").notNull().default(0),
    inCar: boolean("in_car").notNull().default(false),
    state: jsonb("state").notNull(),
    lastSeen: timestamp("last_seen").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("players_name_idx").on(t.name),
    uniqueIndex("players_token_idx").on(t.token),
    index("players_season_seen_idx").on(t.season, t.lastSeen),
  ],
);

export const properties = pgTable(
  "properties",
  {
    id: serial("id").primaryKey(),
    season: text("season").notNull(),
    buildingId: integer("building_id").notNull(),
    ownerId: integer("owner_id").notNull(),
    lab: boolean("lab").notNull().default(false),
    labCollectedAt: timestamp("lab_collected_at"),
    purchasedAt: timestamp("purchased_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("properties_season_building_idx").on(t.season, t.buildingId)],
);

export const streetSessions = pgTable("street_sessions", {
  id: text("id").primaryKey(),
  actorId: integer("actor_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  peerId: integer("peer_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  data: jsonb("data").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
}, t => [index("street_sessions_expiry_idx").on(t.expiresAt)]);

export const streetCrews = pgTable("street_crews", {
  id: text("id").primaryKey(),
  nameKey: text("name_key").notNull().unique(),
  tagKey: text("tag_key").notNull().unique(),
  data: jsonb("data").notNull(),
});

export const crewMemberships = pgTable("crew_memberships", {
  playerId: integer("player_id").primaryKey().references(() => players.id, { onDelete: "cascade" }),
  crewId: text("crew_id").notNull().references(() => streetCrews.id, { onDelete: "cascade" }),
});

export const crewInvitations = pgTable("crew_invitations", {
  id: serial("id").primaryKey(),
  playerId: integer("player_id").notNull().references(() => players.id, { onDelete: "cascade" }),
  crewId: text("crew_id").notNull().references(() => streetCrews.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, t => [uniqueIndex("crew_invitation_pair").on(t.playerId, t.crewId)]);

export const friendships = pgTable(
  "friendships",
  {
    id: serial("id").primaryKey(),
    playerId: integer("player_id").notNull(),
    friendId: integer("friend_id").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("friendships_pair_idx").on(t.playerId, t.friendId)],
);

// Accepted friendships keep their existing reciprocal rows. Requests never
// participate in map markers, location queries, or trade target selection.
export const friendRequests = pgTable(
  "friend_requests",
  {
    id: serial("id").primaryKey(),
    senderId: integer("sender_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    recipientId: integer("recipient_id").notNull().references(() => players.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("friend_requests_pair_idx").on(
      sql`least(${t.senderId}, ${t.recipientId})`,
      sql`greatest(${t.senderId}, ${t.recipientId})`,
    ),
    index("friend_requests_recipient_idx").on(t.recipientId),
    index("friend_requests_sender_idx").on(t.senderId),
  ],
);
