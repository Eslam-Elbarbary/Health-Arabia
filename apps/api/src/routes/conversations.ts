import { Router, type Request, type Response, type NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { getAuthenticatedUser } from "./auth";
import { participantName, permissionsOf } from "../lib/recruitment-privacy";

// Recruitment V2: a doctor or hospital can read a chat only while both identities are visible for the case
// (history may identify either side); sending also needs communication enabled (reversible admin pause).
const READABLE_RELEASE = { is: { doctorIdentityVisible: true, hospitalIdentityVisible: true } };

export const conversationsRouter = Router();

// Middleware: Require authentication
async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ status: "error", message: "Authentication required.", code: "UNAUTHENTICATED" });
      return;
    }
    (req as any).authUser = user;
    next();
  } catch (error) {
    console.error("Conversation auth error:", error);
    res.status(500).json({ status: "error", message: "Internal authentication error." });
  }
}

conversationsRouter.use(requireAuth);

// ---------------------------------------------------------------------------
// GET /api/conversations
// List conversations for the authenticated user (doctor, facility, or platform admin)
// ---------------------------------------------------------------------------
conversationsRouter.get("/", async (req: Request, res: Response) => {
  try {
    const user = (req as any).authUser;

    const conversations = await prisma.conversation.findMany({
      where:
        user.role === "PLATFORM_ADMIN"
          ? {}
          : {
              participants: {
                some: { userId: user.id },
              },
              identityRelease: READABLE_RELEASE,
            },
      include: {
        identityRelease: {
          include: {
            hireRequestItem: {
              include: {
                hireRequest: {
                  include: {
                    job: {
                      select: { id: true, title: true, referenceNumber: true },
                    },
                    facility: {
                      select: { id: true, name: true },
                    },
                  },
                },
                jobCandidate: {
                  include: {
                    doctor: {
                      select: { id: true, fullName: true },
                    },
                  },
                },
              },
            },
          },
        },
        participants: {
          include: {
            user: { select: { id: true, displayName: true, role: true } },
          },
        },
        messages: {
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            sender: { select: { id: true, displayName: true, role: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
      take: 300, // keeps the list light; newest chats first
    });

    const list = conversations.map((c) => {
      const release = c.identityRelease;
      const job = release?.hireRequestItem?.hireRequest?.job;
      const facility = release?.hireRequestItem?.hireRequest?.facility;
      const doctor = release?.hireRequestItem?.jobCandidate?.doctor;

      const myParticipant = c.participants.find((p) => p.userId === user.id);
      const perms = permissionsOf(release);
      const lastMessage = c.messages[0] || null;

      return {
        id: c.id,
        status: c.status,
        readOnlyAt: c.readOnlyAt,
        job: job
          ? {
              id: job.id,
              title: job.title,
              ref: `JO${String(job.referenceNumber).padStart(10, "0")}`,
            }
          : null,
        facilityName: user.role === "PLATFORM_ADMIN" || user.role === "FACILITY" || perms.hospitalIdentityVisible ? facility?.name || "Hospital" : "Hospital",
        doctorName: user.role === "PLATFORM_ADMIN" || user.role === "DOCTOR" || perms.doctorIdentityVisible ? doctor?.fullName || "Candidate" : "Candidate",
        communicationEnabled: perms.communicationEnabled,
        participants: c.participants.map((p) => ({
          userId: p.userId,
          role: p.role,
          name: participantName({ role: p.role, displayName: p.user.displayName }, user.role, perms),
          isCurrentUser: p.userId === user.id,
        })),
        lastMessage: lastMessage
          ? {
              id: lastMessage.id,
              body: lastMessage.body,
              senderId: lastMessage.senderId,
              senderRole: lastMessage.sender.role,
              senderName: participantName({ role: senderRoleOf(c.participants, lastMessage.senderId, lastMessage.sender.role), displayName: lastMessage.sender.displayName }, user.role, perms),
              createdAt: lastMessage.createdAt,
            }
          : null,
        myLastReadAt: myParticipant?.lastReadAt || null,
      };
    });

    res.json({
      status: "success",
      conversations: list,
    });
  } catch (error) {
    console.error("List conversations error:", error);
    res.status(500).json({ status: "error", message: "Failed to list conversations." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/conversations/unread
// Real unread counters: messages from other people after my last read. Counts only (no names,
// no text), limited to chats I take part in (and, for non-admins, that are readable right now).
// ---------------------------------------------------------------------------
conversationsRouter.get("/unread", async (req: Request, res: Response) => {
  try {
    const user = (req as any).authUser;
    const mine = await prisma.conversationParticipant.findMany({
      where: { userId: user.id, ...(user.role === "PLATFORM_ADMIN" ? {} : { conversation: { identityRelease: READABLE_RELEASE } }) },
      select: { conversationId: true, lastReadAt: true },
    });
    const byConversation: Record<string, number> = {};
    let total = 0;
    if (mine.length) {
      const groups = await prisma.message.groupBy({
        by: ["conversationId"],
        where: {
          senderId: { not: user.id },
          OR: mine.map((p) => ({ conversationId: p.conversationId, ...(p.lastReadAt ? { createdAt: { gt: p.lastReadAt } } : {}) })),
        },
        _count: { _all: true },
      });
      for (const g of groups) {
        byConversation[g.conversationId] = g._count._all;
        total += g._count._all;
      }
    }
    res.json({ status: "success", total, byConversation });
  } catch (error) {
    console.error("Unread conversations error:", error);
    res.status(500).json({ status: "error", message: "Failed to load unread counts." });
  }
});

// ---------------------------------------------------------------------------
// GET /api/conversations/:id
// Get full conversation, participants, messages, and mark read
// ---------------------------------------------------------------------------
conversationsRouter.get("/:id", async (req: Request, res: Response) => {
  try {
    const user = (req as any).authUser;
    const conversationId = String(req.params.id);

    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        identityRelease: {
          include: {
            hireRequestItem: {
              include: {
                hireRequest: {
                  include: {
                    job: {
                      select: { id: true, title: true, referenceNumber: true },
                    },
                    facility: {
                      select: { id: true, name: true },
                    },
                  },
                },
                jobCandidate: {
                  include: {
                    doctor: {
                      select: { id: true, fullName: true },
                    },
                  },
                },
              },
            },
          },
        },
        participants: {
          include: {
            user: { select: { id: true, displayName: true, role: true } },
          },
        },
        messages: {
          orderBy: { createdAt: "asc" },
          include: {
            sender: { select: { id: true, displayName: true, role: true } },
          },
        },
      },
    });

    if (!conversation) {
      res.status(404).json({ status: "error", message: "Conversation not found." });
      return;
    }

    // STRICT PARTICIPANT GUARD: User must be a participant or platform admin
    const isParticipant = conversation.participants.some((p) => p.userId === user.id);
    if (!isParticipant && user.role !== "PLATFORM_ADMIN") {
      res.status(403).json({
        status: "error",
        code: "FORBIDDEN",
        message: "You are not an authorized participant in this conversation.",
      });
      return;
    }

    const perms = permissionsOf(conversation.identityRelease);
    if (user.role !== "PLATFORM_ADMIN" && !(perms.doctorIdentityVisible && perms.hospitalIdentityVisible)) {
      res.status(403).json({
        status: "error",
        code: "CHAT_NOT_AVAILABLE",
        message: "This chat is not available right now. Health Arabia will let you know when it is.",
      });
      return;
    }

    // Mark as read for this participant
    if (isParticipant) {
      await prisma.conversationParticipant.update({
        where: {
          conversationId_userId: {
            conversationId: conversation.id,
            userId: user.id,
          },
        },
        data: {
          lastReadAt: new Date(),
        },
      });
    }

    const release = conversation.identityRelease;
    const job = release?.hireRequestItem?.hireRequest?.job;
    const facility = release?.hireRequestItem?.hireRequest?.facility;
    const doctor = release?.hireRequestItem?.jobCandidate?.doctor;

    res.json({
      status: "success",
      conversation: {
        id: conversation.id,
        status: conversation.status,
        readOnlyAt: conversation.readOnlyAt,
        identityReleaseStatus: release?.status,
        job: job
          ? {
              id: job.id,
              title: job.title,
              ref: `JO${String(job.referenceNumber).padStart(10, "0")}`,
            }
          : null,
        facilityName: user.role === "PLATFORM_ADMIN" || user.role === "FACILITY" || perms.hospitalIdentityVisible ? facility?.name || "Hospital" : "Hospital",
        doctorName: user.role === "PLATFORM_ADMIN" || user.role === "DOCTOR" || perms.doctorIdentityVisible ? doctor?.fullName || "Candidate" : "Candidate",
        communicationEnabled: perms.communicationEnabled,
        participants: conversation.participants.map((p) => ({
          userId: p.userId,
          role: p.role,
          name: participantName({ role: p.role, displayName: p.user.displayName }, user.role, perms),
          isCurrentUser: p.userId === user.id,
          joinedAt: p.joinedAt,
        })),
        messages: conversation.messages.map((m) => ({
          id: m.id,
          body: m.body,
          senderId: m.senderId,
          senderRole: m.sender.role,
          senderName: participantName({ role: senderRoleOf(conversation.participants, m.senderId, m.sender.role), displayName: m.sender.displayName }, user.role, perms),
          isMine: m.senderId === user.id,
          createdAt: m.createdAt,
        })),
      },
    });
  } catch (error) {
    console.error("Get conversation detail error:", error);
    res.status(500).json({ status: "error", message: "Failed to load conversation." });
  }
});

// ---------------------------------------------------------------------------
// POST /api/conversations/:id/messages
// Send message in 3-party conversation
// Strictly enforces participant check, read-only gating, and release validity
// ---------------------------------------------------------------------------
conversationsRouter.post("/:id/messages", async (req: Request, res: Response) => {
  try {
    const user = (req as any).authUser;
    const conversationId = String(req.params.id);
    const { body } = req.body || {};

    if (!body || typeof body !== "string" || !body.trim()) {
      res.status(400).json({
        status: "error",
        code: "INVALID_MESSAGE",
        message: "Message body cannot be empty.",
      });
      return;
    }

    const trimmedBody = body.trim();
    if (trimmedBody.length > 5000) {
      res.status(400).json({
        status: "error",
        code: "MESSAGE_TOO_LONG",
        message: "Message exceeds maximum allowed length of 5000 characters.",
      });
      return;
    }

    const conversation = await prisma.conversation.findUnique({
      where: { id: conversationId },
      include: {
        identityRelease: true,
        participants: true,
      },
    });

    if (!conversation) {
      res.status(404).json({ status: "error", message: "Conversation not found." });
      return;
    }

    // STRICT CHECK: User must be a participant
    const isParticipant = conversation.participants.some((p) => p.userId === user.id);
    if (!isParticipant) {
      res.status(403).json({
        status: "error",
        code: "FORBIDDEN",
        message: "You must be a participant in this conversation to send messages.",
      });
      return;
    }

    // STRICT CHECK: Conversation must be ACTIVE
    if (conversation.status === "READ_ONLY") {
      res.status(403).json({
        status: "error",
        code: "CONVERSATION_READ_ONLY",
        message: "This conversation is read-only. No new messages may be sent.",
      });
      return;
    }

    // STRICT CHECK: communication must be enabled for this case (reversible admin permission)
    if (!permissionsOf(conversation.identityRelease).communicationEnabled) {
      res.status(403).json({
        status: "error",
        code: "COMMUNICATION_PAUSED",
        message: "Messaging is paused for this conversation by Health Arabia.",
      });
      return;
    }

    const now = new Date();
    const message = await prisma.$transaction(async (tx) => {
      const msg = await tx.message.create({
        data: {
          conversationId: conversation.id,
          senderId: user.id,
          body: trimmedBody,
        },
        include: {
          sender: { select: { id: true, displayName: true, role: true } },
        },
      });

      // Update conversation timestamp
      await tx.conversation.update({
        where: { id: conversation.id },
        data: { updatedAt: now },
      });

      // Notify other participants
      const otherParticipants = conversation.participants.filter((p) => p.userId !== user.id);
      for (const p of otherParticipants) {
        await tx.notification.create({
          data: {
            userId: p.userId,
            type: "NEW_MESSAGE",
            // No sender name and no preview: either could identify a party or carry contact details.
            data: {
              title: "New message",
              body: "You have a new message in your Health Arabia chat.",
              conversationId: conversation.id,
              messageId: msg.id,
              safe: true,
            },
          },
        });
      }

      return msg;
    });

    res.status(201).json({
      status: "success",
      message: {
        id: message.id,
        conversationId: message.conversationId,
        body: message.body,
        senderId: message.senderId,
        senderRole: message.sender.role,
        senderName: participantName({ role: senderRoleOf(conversation.participants, message.senderId, message.sender.role), displayName: message.sender.displayName }, user.role, permissionsOf(conversation.identityRelease)),
        isMine: true,
        createdAt: message.createdAt,
      },
    });
  } catch (error) {
    console.error("Send message error:", error);
    res.status(500).json({ status: "error", message: "Failed to send message." });
  }
});

/** The participant role of a sender in this conversation (DOCTOR / FACILITY / PLATFORM), else the user role. */
function senderRoleOf(participants: Array<{ userId: string; role: string }>, senderId: string, userRole: string): string {
  return participants.find((p) => p.userId === senderId)?.role ?? userRole;
}
