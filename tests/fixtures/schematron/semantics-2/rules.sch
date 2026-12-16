<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt2">
  <pattern>
    <rule context="range">
      <assert test="@from &lt; @to">@from must come before @to.</assert>
    </rule>
  </pattern>
</schema>
