package com.edusec.backend.exception;

/**
 * Thrown when an event ID is reused with a conflicting payload, corresponding to HTTP 409 Conflict.
 */
public class EventConflictException extends RuntimeException {
    public EventConflictException(String message) {
        super(message);
    }
}
