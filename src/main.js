import { createApp } from 'vue'
import App from './App.vue'
import MockJsonViewer from './views/tests/MockJsonViewer.vue'
import "./style.css"

const app = createApp(process.env.NODE_ENV === 'development' ? MockJsonViewer : App);

if (chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
        if (message.type === "network-request") {
            window.dispatchEvent(
                new CustomEvent("network-request", { detail: message.data })
            );
        }
    });
} else {
    console.warn("chrome.runtime.onMessage não disponível");
}

app.mount('#app');
