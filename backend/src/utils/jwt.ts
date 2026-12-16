import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config/index.js';
import { unauthorized } from './errors.js';

const claimsSchema = z.object({ sub: z.uuid(), email: z.email() });

export interface AuthClaims {
  userId: string;
  email: string;
}

export const signAccessToken = ({ userId, email }: AuthClaims): string =>
  jwt.sign({ email }, config.jwt.secret, {
    subject: userId,
    expiresIn: config.jwt.ttlSeconds,
    algorithm: 'HS256',
  });

export const verifyAccessToken = (token: string): AuthClaims => {
  try {
    const claims = claimsSchema.parse(jwt.verify(token, config.jwt.secret, { algorithms: ['HS256'] }));
    return { userId: claims.sub, email: claims.email };
  } catch {
    throw unauthorized('Invalid or expired token');
  }
};
