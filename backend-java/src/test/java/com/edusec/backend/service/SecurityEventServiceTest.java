package com.edusec.backend.service;

import com.edusec.backend.dto.CreateEventRequest;
import com.edusec.backend.exception.EventConflictException;
import com.edusec.backend.model.SecurityEvent;
import com.edusec.backend.storage.SecurityEventRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.TransactionStatus;
import org.springframework.transaction.support.TransactionCallbackWithoutResult;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@SpringBootTest
class SecurityEventServiceTest {

    @Autowired
    private SecurityEventService securityEventService;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @BeforeEach
    void setUp() {
        jdbcTemplate.execute("DELETE FROM security_events;");
    }

    private CreateEventRequest buildEventRequest(String id, String outcome) {
        CreateEventRequest req = new CreateEventRequest();
        req.setId(id);
        req.setEventType("authentication");
        req.setTimestamp("2026-12-02T12:00:00Z");
        req.setSourceIp("198.51.100.77");
        req.setUsername("soc_admin");
        req.setOutcome(outcome);
        req.setAssetId("auth-node-01");
        req.setMetadata(Map.of("attempt", 1));
        return req;
    }

    @Test
    void generationIsNotIncrementedBeforeCommitAndIncrementsAfterCommit() {
        long genBefore = securityEventService.getEventIngestionGeneration();

        transactionTemplate.execute(new TransactionCallbackWithoutResult() {
            @Override
            protected void doInTransactionWithoutResult(TransactionStatus status) {
                SecurityEventService.IngestResult result =
                    securityEventService.ingestEventIdempotent(buildEventRequest("tx-commit-001", "failure"));

                assertEquals(SecurityEventService.IngestOutcome.CREATED, result.outcome());
                assertEquals(
                    genBefore,
                    securityEventService.getEventIngestionGeneration(),
                    "Generation must not increment before the enclosing transaction commits"
                );
            }
        });

        assertEquals(
            genBefore + 1,
            securityEventService.getEventIngestionGeneration(),
            "Generation must increment once after transaction commit succeeds"
        );
    }

    @Test
    void generationIsNotIncrementedWhenTransactionRollsBack() {
        long genBefore = securityEventService.getEventIngestionGeneration();

        transactionTemplate.execute(new TransactionCallbackWithoutResult() {
            @Override
            protected void doInTransactionWithoutResult(TransactionStatus status) {
                SecurityEventService.IngestResult result =
                    securityEventService.ingestEventIdempotent(buildEventRequest("tx-rollback-001", "failure"));
                assertEquals(SecurityEventService.IngestOutcome.CREATED, result.outcome());
                assertEquals(genBefore, securityEventService.getEventIngestionGeneration());
                status.setRollbackOnly();
            }
        });

        assertEquals(
            genBefore,
            securityEventService.getEventIngestionGeneration(),
            "Generation must not increment when transaction rolls back"
        );
    }

    @Test
    void duplicateAndConflictingEventsDoNotIncrementGeneration() {
        long genBefore = securityEventService.getEventIngestionGeneration();

        SecurityEventService.IngestResult created =
            securityEventService.ingestEventIdempotent(buildEventRequest("dup-gen-001", "failure"));
        assertEquals(SecurityEventService.IngestOutcome.CREATED, created.outcome());
        long genAfterCreate = securityEventService.getEventIngestionGeneration();
        assertEquals(genBefore + 1, genAfterCreate);

        // Identical duplicate
        SecurityEventService.IngestResult duplicate =
            securityEventService.ingestEventIdempotent(buildEventRequest("dup-gen-001", "failed"));
        assertEquals(SecurityEventService.IngestOutcome.DUPLICATE_IDENTICAL, duplicate.outcome());
        assertEquals(genAfterCreate, securityEventService.getEventIngestionGeneration());

        // Conflicting duplicate
        assertThrows(
            EventConflictException.class,
            () -> securityEventService.ingestEventIdempotent(buildEventRequest("dup-gen-001", "success"))
        );
        assertEquals(genAfterCreate, securityEventService.getEventIngestionGeneration());
    }

    @Test
    void directIncrementFallbackWorksWhenNoTransactionSynchronizationIsActive() {
        assertFalse(TransactionSynchronizationManager.isSynchronizationActive());

        SecurityEventRepository mockRepo = mock(SecurityEventRepository.class);
        when(mockRepo.insertIfAbsent(any(SecurityEvent.class))).thenReturn(true);

        SecurityEventService standaloneService = new SecurityEventService(mockRepo);
        assertEquals(0L, standaloneService.getEventIngestionGeneration());

        standaloneService.ingestEventIdempotent(buildEventRequest("standalone-001", "success"));
        assertEquals(1L, standaloneService.getEventIngestionGeneration());
    }
}
