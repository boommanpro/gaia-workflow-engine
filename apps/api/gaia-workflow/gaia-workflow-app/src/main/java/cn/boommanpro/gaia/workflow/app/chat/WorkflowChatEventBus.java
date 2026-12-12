package cn.boommanpro.gaia.workflow.app.chat;

import cn.hutool.json.JSONObject;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 工作流对话事件总线（2026-12-12 对话运行面提案）。
 *
 * <p>帧语义与 {@code SessionEventBus} 同款（seq 单调、缓冲重放、订阅广播），但独立实现：
 * agent 会话总线挂了 SessionEventRecorder（落 agent_session_event 表），对话执行事件
 * 不入 agent 会话存储，复用会污染会话事件流。键 = executionId（一次 chat 触发一次执行）。</p>
 */
@Slf4j
@Component
public class WorkflowChatEventBus {

    private static final int BUFFER_CAP = 500;
    private static final long CHANNEL_TTL_MS = 30 * 60 * 1000L;

    private static final class BufferedEvent {
        final long seq;
        final String type;
        final JSONObject data;

        BufferedEvent(long seq, String type, JSONObject data) {
            this.seq = seq;
            this.type = type;
            this.data = data;
        }
    }

    private static final class Channel {
        long seq = 0;
        long lastActiveAt = System.currentTimeMillis();
        final List<BufferedEvent> buffer = new ArrayList<>();
        final List<Subscriber> subscribers = new ArrayList<>();
    }

    public interface Subscriber {
        /** @return false = 连接已死，调用方负责移除订阅 */
        boolean send(long seq, String type, JSONObject data);
    }

    private final Map<String, Channel> channels = new ConcurrentHashMap<>();

    public void publish(String executionId, String type, JSONObject data) {
        if (executionId == null || executionId.isEmpty() || type == null) {
            return;
        }
        Channel channel = channels.computeIfAbsent(executionId, k -> new Channel());
        long seq;
        synchronized (channel) {
            seq = ++channel.seq;
            channel.buffer.add(new BufferedEvent(seq, type, data));
            while (channel.buffer.size() > BUFFER_CAP) {
                channel.buffer.remove(0);
            }
        }
        synchronized (channel.subscribers) {
            for (Subscriber subscriber : new ArrayList<>(channel.subscribers)) {
                try {
                    if (!subscriber.send(seq, type, data)) {
                        channel.subscribers.remove(subscriber);
                    }
                } catch (Exception e) {
                    channel.subscribers.remove(subscriber);
                }
            }
        }
    }

    /** 订阅（Last-Event-ID 精确重放：缓冲覆盖范围内不丢不重；超出范围从当前开始）。 */
    public Runnable subscribe(String executionId, Long lastEventId, Subscriber subscriber) {
        Channel channel = channels.computeIfAbsent(executionId, k -> new Channel());
        if (lastEventId != null) {
            synchronized (channel) {
                for (BufferedEvent event : channel.buffer) {
                    if (event.seq <= lastEventId) {
                        continue;
                    }
                    try {
                        if (!subscriber.send(event.seq, event.type, event.data)) {
                            return () -> removeSubscriber(channel, subscriber);
                        }
                    } catch (Exception e) {
                        return () -> removeSubscriber(channel, subscriber);
                    }
                }
            }
        }
        synchronized (channel.subscribers) {
            channel.subscribers.add(subscriber);
        }
        return () -> removeSubscriber(channel, subscriber);
    }

    private void removeSubscriber(Channel channel, Subscriber subscriber) {
        synchronized (channel.subscribers) {
            channel.subscribers.remove(subscriber);
        }
    }

    /** 终态事件后清缓冲尾部引用（run_finished/run_failed/run_waiting 后调用，防泄漏） */
    public void scheduleCleanup(String executionId) {
        long cutoff = System.currentTimeMillis() - CHANNEL_TTL_MS;
        Iterator<Map.Entry<String, Channel>> it = channels.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, Channel> entry = it.next();
            if (entry.getValue().lastActiveAt < cutoff && entry.getValue().subscribers.isEmpty()) {
                it.remove();
            }
        }
    }
}
