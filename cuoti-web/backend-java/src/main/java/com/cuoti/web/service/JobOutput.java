package com.cuoti.web.service;

import java.util.Map;

/**
 * 后台任务处理器返回的文件结果（对应 Node 任务 handler 返回的 { buffer, filename, contentType, meta }）。
 */
public record JobOutput(byte[] buffer, String filename, String contentType, Map<String, Object> meta) {
}
