<script>
  export let elementRoot = undefined;
</script>

<div class="window-content" bind:this={elementRoot}><slot /><slot name="left" /></div>
