-- Safe additive enum update for voided predictions (never-bowled / partly-bowled overs)
ALTER TYPE "PredictionStatus" ADD VALUE IF NOT EXISTS 'VOID';
