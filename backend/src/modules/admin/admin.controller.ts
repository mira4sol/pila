import type { RequestHandler } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/authenticate.js';
import { parse } from '../../utils/validation.js';
import {
  adminUpdateUserKycStatus,
  adminUpdateUserRole,
  getAdminOverview,
  getAdminUserDetail,
  listAdminUsers,
} from './admin.service.js';

const userIdParamsSchema = z.object({
  userId: z.uuid('Invalid user ID'),
});

const listUsersQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  kyc: z.enum(['all', 'unverified', 'pending', 'verified', 'failed']).default('all'),
  role: z.enum(['all', 'user', 'admin']).default('all'),
  sort: z.enum(['holdings_desc', 'holdings_asc', 'newest', 'oldest', 'email_asc']).default('holdings_desc'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

const updateKycBodySchema = z.object({
  kycStatus: z.enum(['unverified', 'pending', 'verified']),
});

const updateRoleBodySchema = z.object({
  role: z.enum(['user', 'admin']),
});

export const getOverview: RequestHandler = async (_req, res) => {
  res.json(await getAdminOverview());
};

export const getUsers: RequestHandler = async (req, res) => {
  const query = parse(listUsersQuerySchema, req.query);
  res.json(
    await listAdminUsers({
      q: query.q || undefined,
      kyc: query.kyc === 'all' ? undefined : query.kyc,
      role: query.role === 'all' ? undefined : query.role,
      sort: query.sort,
      limit: query.limit,
      offset: query.offset,
    }),
  );
};

export const getUserDetail: RequestHandler = async (req, res) => {
  const { userId } = parse(userIdParamsSchema, req.params);
  res.json(await getAdminUserDetail(userId));
};

export const patchUserKyc: RequestHandler = async (req, res) => {
  const { userId: adminUserId } = requireAuth(req);
  const { userId } = parse(userIdParamsSchema, req.params);
  const { kycStatus } = parse(updateKycBodySchema, req.body);
  res.json(await adminUpdateUserKycStatus(adminUserId, userId, kycStatus));
};

export const patchUserRole: RequestHandler = async (req, res) => {
  const { userId: adminUserId } = requireAuth(req);
  const { userId } = parse(userIdParamsSchema, req.params);
  const { role } = parse(updateRoleBodySchema, req.body);
  res.json(await adminUpdateUserRole(adminUserId, userId, role));
};
