declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: {
        id: string;
        email: string;
        role: "BUYER" | "SELLER" | "ADMIN";
      };
    }
  }
}

export {};
