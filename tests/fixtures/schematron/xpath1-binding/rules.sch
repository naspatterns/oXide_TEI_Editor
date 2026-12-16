<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern>
    <rule context="chapter">
      <assert test="matches(@n, '^[0-9]+$')">@n must be digits.</assert>
      <assert test="@title">A chapter needs a title.</assert>
    </rule>
  </pattern>
</schema>
