package com.cuoti.web;

import com.cuoti.web.config.JobSettings;
import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 后台任务 worker 开关（切流混合部署用）：默认开启，CUOTI_JOB_WORKER=0 时只初始化队列、不轮询任务。
 */
class JobSettingsTest {

    @Test
    void workerEnabledByDefaultAndCanBeDisabledByEnv() {
        assertTrue(new JobSettings(new MockEnvironment()).jobWorker());
        assertFalse(new JobSettings(new MockEnvironment().withProperty("CUOTI_JOB_WORKER", "0")).jobWorker());
        assertFalse(new JobSettings(new MockEnvironment().withProperty("CUOTI_JOB_WORKER", "false")).jobWorker());
        assertFalse(new JobSettings(new MockEnvironment().withProperty("cuoti.job-worker", "off")).jobWorker());
        assertTrue(new JobSettings(new MockEnvironment().withProperty("CUOTI_JOB_WORKER", "1")).jobWorker());
    }
}
