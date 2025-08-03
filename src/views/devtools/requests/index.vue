<template>
  <div class="requests-view">
    <h2>Network Requests</h2>
    <!-- <table class="requests-table">
      <thead>
        <tr>
          <th>Method</th>
          <th>URL</th>
          <th>Status</th>
          <th>Time (ms)</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="req in requests" :key="req.id">
          <td>{{ req.method }}</td>
          <td class="url-cell">{{ req.url }}</td>
          <td>{{ req.status }}</td>
          <td>{{ req.time }}</td>
        </tr>
        <tr v-if="requests.length === 0">
          <td colspan="4" class="empty">No requests captured.</td>
        </tr>
      </tbody>
    </table> -->
    {{ datas }}
  </div>
</template>

<script setup>
import { ref } from "vue";
import { onMounted } from "vue";

const requests = ref([]),
  datas = ref([]);

onMounted(() => {
  window.addEventListener("network-request", (event) => {
    console.log(requests);
    requests.value.push(event.detail);
  });
  // window.addEventListener("all-requests", (event) => {
  //   console.log(datas);
  //   datas.value.push(event.detail);
  // });
});
</script>

<style scoped>
.requests-view {
  padding: 16px;
  font-family: Arial, sans-serif;
}
.requests-table {
  width: 100%;
  border-collapse: collapse;
  margin-top: 12px;
}
.requests-table th,
.requests-table td {
  border: 1px solid #ddd;
  padding: 8px;
  text-align: left;
}
.requests-table th {
  background: #213547;
}
.url-cell {
  max-width: 400px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.empty {
  text-align: center;
  color: #888;
}
</style>
