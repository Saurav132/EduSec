package com.edusec.backend.auth;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Thread-safe, strictly bounded in-memory sliding-window rate limiter for authentication verification.
 * Enforces atomic state transitions, isolated lockout retention, and fail-closed capacity shedding.
 */
@Component
public class RateLimiter {

    private static final Logger log = LoggerFactory.getLogger(RateLimiter.class);

    public static final int MAX_TRACKED_IPS = 1000;
    public static final int MAX_LOCKOUTS = 1000;
    public static final int MAX_ATTEMPTS = 5;
    public static final long WINDOW_MILLIS = 60_000L; // 60 seconds

    public enum RejectionReason {
        NONE,
        INDIVIDUAL_LOCKOUT,
        CAPACITY_EXHAUSTED
    }

    public record RateLimitResult(
        boolean allowed,
        int attemptsInWindow,
        long retryAfterSeconds,
        RejectionReason reason
    ) {}

    private final Object lock = new Object();

    // 1. Sliding-window attempt timestamps for non-locked-out IPs
    private final Map<String, List<Long>> buckets = new HashMap<>(16);

    // 2. Dedicated store for active lockouts (clientIp -> lockoutExpiresAt epoch ms)
    private final Map<String, Long> activeLockouts = new HashMap<>(16);

    /**
     * Production entry point: timestamp is resolved strictly inside the monitor
     * to guarantee non-decreasing chronological order under concurrent load.
     */
    public RateLimitResult checkAndConsume(String clientIp) {
        synchronized (lock) {
            return checkAndConsumeInternal(clientIp, Instant.now());
        }
    }

    /**
     * Deterministic time entry point (for tests and custom clock injection).
     * Safely handles out-of-order, historical, or simulated timestamps without FIFO assumptions.
     */
    public RateLimitResult checkAndConsume(String clientIp, Instant now) {
        synchronized (lock) {
            return checkAndConsumeInternal(clientIp, now);
        }
    }

    private RateLimitResult checkAndConsumeInternal(String clientIp, Instant now) {
        if (clientIp == null || clientIp.isBlank()) {
            log.warn("RateLimiter invoked with invalid or missing client IP; rejecting without bucket allocation.");
            return new RateLimitResult(false, 0, 60, RejectionReason.CAPACITY_EXHAUSTED);
        }

        long nowMillis = now.toEpochMilli();
        long windowStart = nowMillis - WINDOW_MILLIS;

        // STEP 1: Atomic Expiry Sweep
        // Purge expired individual lockouts
        activeLockouts.entrySet().removeIf(e -> e.getValue() <= nowMillis);

        // Purge empty or expired attempt buckets across the table
        buckets.entrySet().removeIf(e -> {
            List<Long> attempts = e.getValue();
            attempts.removeIf(ts -> ts <= windowStart);
            return attempts.isEmpty();
        });

        // STEP 2: Check Individual Recorded Lockout
        Long lockoutExpiry = activeLockouts.get(clientIp);
        if (lockoutExpiry != null) {
            long retryAfter = Math.max(1, (lockoutExpiry - nowMillis + 999) / 1000);
            return new RateLimitResult(false, MAX_ATTEMPTS, retryAfter, RejectionReason.INDIVIDUAL_LOCKOUT);
        }

        // STEP 3: Evaluate Already Tracked IP
        List<Long> attempts = buckets.get(clientIp);
        if (attempts != null) {
            // Prune timestamps older than sliding window using order-independent removeIf
            attempts.removeIf(ts -> ts <= windowStart);

            if (attempts.size() < MAX_ATTEMPTS) {
                attempts.add(nowMillis);
                return new RateLimitResult(true, attempts.size(), 0, RejectionReason.NONE);
            }

            // Attempt limit reached (5 attempts in window)
            if (activeLockouts.size() < MAX_LOCKOUTS) {
                // Lockout table has available capacity: promote to activeLockouts
                long expiry = nowMillis + WINDOW_MILLIS;
                activeLockouts.put(clientIp, expiry);
                buckets.remove(clientIp);
                return new RateLimitResult(false, MAX_ATTEMPTS, 60, RejectionReason.INDIVIDUAL_LOCKOUT);
            } else {
                // Lockout table full of unexpired entries: retain timestamps in buckets
                // Do not evict unexpired lockouts; find true oldest timestamp regardless of order
                long oldest = attempts.stream().mapToLong(Long::longValue).min().orElse(nowMillis);
                long retryAfter = Math.max(1, (WINDOW_MILLIS - (nowMillis - oldest) + 999) / 1000);
                return new RateLimitResult(false, attempts.size(), retryAfter, RejectionReason.CAPACITY_EXHAUSTED);
            }
        }

        // STEP 4: Evaluate New / Untracked IP
        // Condition 4A: Lockout Table Saturated -> Fail-Closed Shedding
        if (activeLockouts.size() >= MAX_LOCKOUTS) {
            long earliestExpiry = activeLockouts.values().stream()
                .mapToLong(Long::longValue)
                .min()
                .orElse(nowMillis + WINDOW_MILLIS);
            long advisoryRetryAfter = Math.min(60, Math.max(1, (earliestExpiry - nowMillis + 999) / 1000));
            // Untracked IP has 0 recorded attempts in this window
            return new RateLimitResult(false, 0, advisoryRetryAfter, RejectionReason.CAPACITY_EXHAUSTED);
        }

        // Condition 4B: Bucket Capacity Saturated -> Fail-Closed Shedding
        if (buckets.size() >= MAX_TRACKED_IPS) {
            long earliestAttemptExpiry = buckets.values().stream()
                .flatMap(List::stream)
                .mapToLong(Long::longValue)
                .min()
                .orElse(nowMillis) + WINDOW_MILLIS;
            long advisoryRetryAfter = Math.min(60, Math.max(1, (earliestAttemptExpiry - nowMillis + 999) / 1000));
            // Untracked IP has 0 recorded attempts in this window
            return new RateLimitResult(false, 0, advisoryRetryAfter, RejectionReason.CAPACITY_EXHAUSTED);
        }

        // Condition 4C: Normal Admission of New IP
        List<Long> newAttempts = new ArrayList<>(MAX_ATTEMPTS);
        newAttempts.add(nowMillis);
        buckets.put(clientIp, newAttempts);
        return new RateLimitResult(true, 1, 0, RejectionReason.NONE);
    }

    public int getTrackedIpCount() {
        synchronized (lock) {
            return buckets.size();
        }
    }

    public int getActiveLockoutCount() {
        synchronized (lock) {
            return activeLockouts.size();
        }
    }

    // Package-private test support helpers (strictly excluded from public production API)
    /* package-private */ void resetForTesting() {
        synchronized (lock) {
            buckets.clear();
            activeLockouts.clear();
        }
    }

    /* package-private */ void seedLockoutForTesting(String ip, Instant expiry) {
        synchronized (lock) {
            activeLockouts.put(ip, expiry.toEpochMilli());
        }
    }

    /* package-private */ void seedAttemptForTesting(String ip, Instant timestamp) {
        synchronized (lock) {
            buckets.computeIfAbsent(ip, k -> new ArrayList<>(MAX_ATTEMPTS)).add(timestamp.toEpochMilli());
        }
    }

    /* package-private */ boolean isRecordedLockoutForTesting(String ip) {
        synchronized (lock) {
            return activeLockouts.containsKey(ip);
        }
    }
}
