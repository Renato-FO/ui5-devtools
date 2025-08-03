<template>
  <JsonViewer :data="declarationsSetData" :initialExpandLevel="4" />
</template>

<script setup>
import JsonViewer from '../tabs/Network/components/JsonViewer.vue';
import declarationsSetData from '../../../src/tests/responses/batches/DeclarationsSet.json';
</script>

<style scoped>
/* Add any specific styles for your mock component here */
</style>
