<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern>
    <rule context="chapter" role="warning">
      <assert test="@title">Rule role: warning.</assert>
    </rule>
  </pattern>
  <pattern>
    <rule context="chapter" role="info">
      <assert test="@n">Rule role: info.</assert>
      <assert test="@lang" role="error">Own role: error.</assert>
    </rule>
  </pattern>
  <pattern>
    <rule context="chapter">
      <assert test="not(@draft)">Assert without role.</assert>
      <report test="@draft">Report without role.</report>
    </rule>
  </pattern>
</schema>
