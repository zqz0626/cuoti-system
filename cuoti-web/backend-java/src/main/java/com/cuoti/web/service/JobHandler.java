package com.cuoti.web.service;

/** 一种后台任务类型的处理器（相当于 Node 任务队列的 registerHandler(type, handler)）。 */
@FunctionalInterface
public interface JobHandler {

    JobOutput handle(JobContext context) throws Exception;
}
