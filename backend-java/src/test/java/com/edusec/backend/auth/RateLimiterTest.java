package com.edusec.backend.auth;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class RateLimiterTest {

    private RateLimiter rateLimiter;

    @BeforeEach
    void setUp() {
        rateLimiter = new RateLimiter();
    }

    /**
     * Requirement: Preserves exact existing semantics (5 allowed attempts within 60s, 6th rejected).
     */
    @Test
    void allowsExactFiveAttemptsAndRejectsSixth() {
        Instant now = Instant.parse("2026-11-09T12:00:00Z");
        String ip = "192.168.1.10";

        for (int i = 1; i <= 5; i++) {
            RateLimiter.RateLimitResult res = rateLimiter.checkAndConsume(ip, now.plusMillis(i * 100));
            assertTrue(res.allowed(), "Attempt " + i + " must be allowed");
            assertEquals(i, res.attemptsInWindow());
            assertEquals(RateLimiter.RejectionReason.NONE, res.reason());
        }

        // 6th attempt must be rejected
        RateLimiter.RateLimitResult sixth = rateLimiter.checkAndConsume(ip, now.plusMillis(600));
        assertFalse(sixth.allowed(), "6th attempt must be rejected");
        assertEquals(RateLimiter.RejectionReason.INDIVIDUAL_LOCKOUT, sixth.reason());
        assertEquals(60, sixth.retryAfterSeconds());
    }

    /**
     * Requirement 1: Deliberately out-of-order timestamps must be correctly pruned
     * without relying on FIFO order, maintaining accurate attempt counts.
     */
    @Test
    void outOfOrderTimestampsHandledCorrectly() {
        Instant baseTime = Instant.parse("2026-11-09T12:00:00Z");
        String ip = "192.168.10.5";

        // Seed 3 timestamps deliberately out of chronological order:
        // t + 50s, then t + 10s, then t + 30s
        rateLimiter.seedAttemptForTesting(ip, baseTime.plusSeconds(50));
        rateLimiter.seedAttemptForTesting(ip, baseTime.plusSeconds(10));
        rateLimiter.seedAttemptForTesting(ip, baseTime.plusSeconds(30));

        // Advance time to baseTime + 75s (sliding window is [baseTime + 15s to baseTime + 75s])
        // t + 10s should be pruned (older than 60s); t + 30s and t + 50s should remain
        RateLimiter.RateLimitResult res = rateLimiter.checkAndConsume(ip, baseTime.plusSeconds(75));

        // 2 remaining + 1 new attempt = 3 attempts in window
        assertTrue(res.allowed(), "Attempt must be allowed since count within window is 3 < 5");
        assertEquals(3, res.attemptsInWindow(), "Must accurately count remaining timestamps after out-of-order pruning");
        assertEquals(RateLimiter.RejectionReason.NONE, res.reason());
    }

    /**
     * Requirement 2: For untracked IPs rejected via capacity exhaustion,
     * attemptsInWindow must be 0, never a false count of 5.
     */
    @Test
    void untrackedIpRejectedUnderSaturationReportsZeroAttempts() {
        Instant baseTime = Instant.parse("2026-11-09T12:00:00Z");

        // Fill activeLockouts to capacity (1,000 entries)
        for (int i = 0; i < RateLimiter.MAX_LOCKOUTS; i++) {
            rateLimiter.seedLockoutForTesting("10.0." + (i / 250) + "." + (i % 250), baseTime.plusSeconds(40));
        }

        // Untracked IP attempts authentication
        String untrackedIp = "198.51.100.99";
        RateLimiter.RateLimitResult res = rateLimiter.checkAndConsume(untrackedIp, baseTime);

        assertFalse(res.allowed());
        assertEquals(RateLimiter.RejectionReason.CAPACITY_EXHAUSTED, res.reason());
        assertEquals(0, res.attemptsInWindow(), "Untracked IP rejected due to capacity exhaustion must report 0 attempts");
        assertEquals(0, rateLimiter.getTrackedIpCount(), "No bucket may be allocated for shed untracked IP");
        assertEquals(1000, rateLimiter.getActiveLockoutCount(), "Unexpired lockouts must never be evicted");
    }

    /**
     * When lockout capacity is full, a tracked IP hitting the limit preserves its history.
     */
    @Test
    void trackedIpHittingLimitDuringLockoutSaturationPreservesHistory() {
        Instant baseTime = Instant.parse("2026-11-09T12:00:00Z");

        // Pre-track IP A with 5 attempts
        String ipA = "192.168.5.50";
        for (int i = 0; i < 5; i++) {
            rateLimiter.seedAttemptForTesting(ipA, baseTime.plusSeconds(i));
        }

        // Fill lockout table to capacity
        for (int i = 0; i < RateLimiter.MAX_LOCKOUTS; i++) {
            rateLimiter.seedLockoutForTesting("10.0." + (i / 250) + "." + (i % 250), baseTime.plusSeconds(45));
        }

        // 6th attempt occurs during saturation
        RateLimiter.RateLimitResult res = rateLimiter.checkAndConsume(ipA, baseTime.plusSeconds(10));
        assertFalse(res.allowed());
        assertEquals(RateLimiter.RejectionReason.CAPACITY_EXHAUSTED, res.reason());
        assertFalse(rateLimiter.isRecordedLockoutForTesting(ipA), "Must not claim individual recorded lockout");

        // Window expires after 61 seconds; IP A regains allowance
        RateLimiter.RateLimitResult recovered = rateLimiter.checkAndConsume(ipA, baseTime.plusSeconds(65));
        assertTrue(recovered.allowed(), "IP A must regain capacity once attempts drop outside sliding window");
    }

    /**
     * Invalid/blank client IP is rejected with 0 attempts and not merged into 'unknown'.
     */
    @Test
    void invalidClientIpRejectedWithoutBucketAllocation() {
        Instant now = Instant.parse("2026-11-09T12:00:00Z");

        RateLimiter.RateLimitResult resNull = rateLimiter.checkAndConsume(null, now);
        assertFalse(resNull.allowed());
        assertEquals(0, resNull.attemptsInWindow());
        assertEquals(RateLimiter.RejectionReason.CAPACITY_EXHAUSTED, resNull.reason());

        RateLimiter.RateLimitResult resBlank = rateLimiter.checkAndConsume("   ", now);
        assertFalse(resBlank.allowed());
        assertEquals(0, resBlank.attemptsInWindow());

        assertEquals(0, rateLimiter.getTrackedIpCount(), "Invalid IPs must not allocate buckets");
    }

    /**
     * Requirement: Improved Concurrency Test:
     * - 2,000 total requests across 50 threads (40 req/thread for 5 distinct IPs).
     * - Retains Future<?> references and calls get() to propagate worker exceptions.
     * - Uses finally to ensure executor shutdown and termination.
     * - Verifies all 2,000 requests complete and exact 5 allowed attempts per IP.
     */
    @Test
    void concurrentRequestsGuaranteeAtomicityAndBounds() throws Exception {
        int totalRequests = 2000;
        int threads = 50;
        int requestsPerThread = totalRequests / threads; // 40 requests per thread
        ExecutorService executor = Executors.newFixedThreadPool(threads);
        CountDownLatch startLatch = new CountDownLatch(1);
        Instant now = Instant.parse("2026-11-09T12:00:00Z");

        AtomicInteger completedRequests = new AtomicInteger();
        AtomicInteger allowedCount = new AtomicInteger();
        AtomicInteger rejectedCount = new AtomicInteger();

        List<Future<?>> futures = new ArrayList<>(threads);

        try {
            for (int t = 0; t < threads; t++) {
                final int threadId = t;
                Future<?> future = executor.submit(() -> {
                    try {
                        startLatch.await(); // Synchronize all threads to fire simultaneously
                        String ip = "10.0.0." + (threadId % 5); // 5 distinct target IPs
                        for (int r = 0; r < requestsPerThread; r++) {
                            RateLimiter.RateLimitResult res = rateLimiter.checkAndConsume(ip, now.plusMillis(r));
                            if (res.allowed()) {
                                allowedCount.incrementAndGet();
                            } else {
                                rejectedCount.incrementAndGet();
                            }
                            completedRequests.incrementAndGet();
                        }
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        throw new RuntimeException("Worker thread interrupted", e);
                    }
                });
                futures.add(future);
            }

            startLatch.countDown(); // Fire all 50 threads simultaneously

            // Propagate any exceptions from worker threads
            for (Future<?> future : futures) {
                future.get(10, TimeUnit.SECONDS);
            }
        } finally {
            executor.shutdown();
            assertTrue(executor.awaitTermination(5, TimeUnit.SECONDS), "Executor must terminate cleanly");
        }

        // Verify all 2,000 requests completed
        assertEquals(2000, completedRequests.get(), "All 2,000 requests must complete");

        // Across each of the 5 IPs, exactly 5 attempts must be allowed (total 25 allowed)
        assertEquals(25, allowedCount.get(), "Each of the 5 IPs must be permitted exactly 5 attempts");
        assertEquals(1975, rejectedCount.get(), "All remaining 1,975 requests must be rejected with 429");

        // Verify map bounds
        assertTrue(rateLimiter.getTrackedIpCount() <= RateLimiter.MAX_TRACKED_IPS);
        assertTrue(rateLimiter.getActiveLockoutCount() <= RateLimiter.MAX_LOCKOUTS);
    }
}
